// Pure, SSR-safe DAG upstream variable resolution, template interpolation, and graph validation for @jeryfan/kumi/workflow.
import type { WorkflowEdge, WorkflowNode } from './types.js'
import type {
  ResolveUpstreamVariablesOptions,
  ValidateWorkflowGraphOptions,
  WorkflowNodeOutputSchema,
  WorkflowValidationIssue,
  WorkflowVariableDefinition,
  WorkflowVariableGroup,
  WorkflowVariableScope
} from './workflowTypes.js'

const TEMPLATE_VAR_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g

export function extractTemplateVariables(text: string): readonly string[] {
  if (!text || !text.includes('{{')) return []
  const found: string[] = []
  const seen = new Set<string>()
  const matcher = new RegExp(TEMPLATE_VAR_REGEX.source, 'g')
  let match = matcher.exec(text)
  while (match !== null) {
    const key = match[1]?.trim()
    if (key && !seen.has(key)) {
      seen.add(key)
      found.push(key)
    }
    match = matcher.exec(text)
  }
  return found
}

export function interpolateTemplateVariables(
  text: string,
  values: Readonly<Record<string, unknown>>
): string {
  if (!text || !text.includes('{{')) return text
  return text.replace(TEMPLATE_VAR_REGEX, (fullMatch, rawKey: string) => {
    const key = rawKey.trim()
    if (!Object.hasOwn(values, key)) return fullMatch
    const resolved = values[key]
    if (resolved === undefined || resolved === null) return ''
    if (typeof resolved === 'string') return resolved
    if (typeof resolved === 'number' || typeof resolved === 'boolean') return String(resolved)
    try {
      return JSON.stringify(resolved)
    } catch {
      // Why: Circular or non-serializable host objects fall back to string coercion.
      return String(resolved)
    }
  })
}

export function getUpstreamNodeIds(
  nodeId: string,
  edges: readonly WorkflowEdge[]
): readonly string[] {
  const incomingByTarget = new Map<string, string[]>()
  for (const edge of edges) {
    const list = incomingByTarget.get(edge.target) ?? []
    list.push(edge.source)
    incomingByTarget.set(edge.target, list)
  }

  // Step 1: Collect all reachable upstream ancestor IDs safely (cycle-proof).
  const visited = new Set<string>([nodeId])
  const ancestors: string[] = []
  const queue: string[] = [...(incomingByTarget.get(nodeId) ?? [])]

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current || visited.has(current)) continue
    visited.add(current)
    ancestors.push(current)
    const parents = incomingByTarget.get(current)
    if (parents) {
      for (const parent of parents) {
        if (!visited.has(parent)) {
          queue.push(parent)
        }
      }
    }
  }

  if (ancestors.length <= 1) return ancestors

  // Step 2: Topologically sort the induced upstream subgraph (Kahn's algorithm) so shortcut edges
  // never invert parent-before-child ordering; append any cycle members deterministically.
  const ancestorSet = new Set(ancestors)
  const inDegree = new Map<string, number>()
  const outgoing = new Map<string, string[]>()
  for (const id of ancestors) {
    inDegree.set(id, 0)
    outgoing.set(id, [])
  }
  for (const edge of edges) {
    if (
      !ancestorSet.has(edge.source) ||
      !ancestorSet.has(edge.target) ||
      edge.source === edge.target
    ) {
      continue
    }
    outgoing.get(edge.source)?.push(edge.target)
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1)
  }

  const ready: string[] = []
  for (const id of ancestors.toReversed()) {
    if ((inDegree.get(id) ?? 0) === 0) {
      ready.push(id)
    }
  }

  const sorted: string[] = []
  const placed = new Set<string>()
  while (ready.length > 0) {
    const curr = ready.shift()
    if (!curr || placed.has(curr)) continue
    placed.add(curr)
    sorted.push(curr)
    for (const next of outgoing.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, nextDeg)
      if (nextDeg === 0 && !placed.has(next)) {
        ready.push(next)
      }
    }
  }

  for (const id of ancestors.toReversed()) {
    if (!placed.has(id)) sorted.push(id)
  }
  return sorted
}

export function resolveUpstreamVariables({
  nodeId,
  nodes,
  edges,
  globalVariables = [],
  getNodeOutputs,
  getContainerScopedVariables,
  runtimeValues,
  overriddenKeys
}: ResolveUpstreamVariablesOptions): readonly WorkflowVariableGroup[] {
  const groups: WorkflowVariableGroup[] = []

  const scopeOrder: readonly { readonly scope: WorkflowVariableScope; readonly title: string }[] = [
    { scope: 'sys', title: 'System' },
    { scope: 'env', title: 'Environment' },
    { scope: 'conversation', title: 'Conversation' }
  ]

  for (const { scope, title } of scopeOrder) {
    const vars = globalVariables
      .filter((item) => item.scope === scope)
      .map((item) => hydrateVariableValue(item, runtimeValues, overriddenKeys))
    if (vars.length > 0) {
      groups.push({
        id: `scope:${scope}`,
        title,
        scope,
        variables: vars
      })
    }
  }

  const nodeMap = new Map<string, WorkflowNode>()
  for (const node of nodes) {
    nodeMap.set(node.id, node)
  }

  // Collect ancestor containers (outermost -> innermost) so descendants inherit outer upstream nodes
  // AND gain exclusive access to container-scoped variables (item, index, loop.*).
  const ancestorContainers = getAncestorContainers(nodeId, nodeMap)
  const ancestorContainerIds = new Set(ancestorContainers.map((c) => c.id))

  const upstreamOrdered: string[] = []
  const seenUpstream = new Set<string>()
  for (const container of ancestorContainers) {
    for (const id of getUpstreamNodeIds(container.id, edges)) {
      if (!seenUpstream.has(id) && id !== nodeId && !ancestorContainerIds.has(id)) {
        seenUpstream.add(id)
        upstreamOrdered.push(id)
      }
    }
  }
  for (const id of getUpstreamNodeIds(nodeId, edges)) {
    if (!seenUpstream.has(id) && !ancestorContainerIds.has(id)) {
      seenUpstream.add(id)
      upstreamOrdered.push(id)
    }
  }

  for (const upstreamId of upstreamOrdered) {
    const upstreamNode = nodeMap.get(upstreamId)
    if (!upstreamNode || upstreamNode.variant === 'note') continue
    const schema = resolveNodeOutputSchema(upstreamNode, getNodeOutputs)
    if (schema.length === 0) continue

    const variables: WorkflowVariableDefinition[] = schema.map((out) => {
      const key = out.key ?? `${upstreamNode.id}.${out.name}`
      return hydrateVariableValue(
        {
          key,
          name: out.name,
          label: out.label ?? out.name,
          type: out.type,
          scope: 'node',
          nodeId: upstreamNode.id,
          nodeTitle: upstreamNode.title,
          nodeIcon: upstreamNode.icon,
          description: out.description
        },
        runtimeValues,
        overriddenKeys
      )
    })

    groups.push({
      id: `node:${upstreamNode.id}`,
      title: upstreamNode.title,
      scope: 'node',
      nodeId: upstreamNode.id,
      nodeStatus: upstreamNode.status,
      icon: upstreamNode.icon,
      variables
    })
  }

  // Expose container-scoped variables (e.g. item, index, loop.*) ONLY to descendants of each container.
  for (const container of ancestorContainers) {
    const scopedSchema = resolveContainerScopedSchema(
      container,
      getContainerScopedVariables,
      getNodeOutputs
    )
    if (scopedSchema.length === 0) continue

    const variables: WorkflowVariableDefinition[] = scopedSchema.map((out) => {
      const key = out.key ?? `${container.id}.${out.name}`
      return hydrateVariableValue(
        {
          key,
          name: out.name,
          label: out.label ?? out.name,
          type: out.type,
          scope: 'node',
          nodeId: container.id,
          nodeTitle: container.title,
          nodeIcon: container.icon,
          description: out.description
        },
        runtimeValues,
        overriddenKeys
      )
    })

    groups.push({
      id: `container:${container.id}`,
      title: container.title,
      scope: 'node',
      nodeId: container.id,
      nodeStatus: container.status,
      icon: container.icon,
      variables
    })
  }

  return groups
}

export function detectWorkflowCycles(
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[]
): readonly (readonly string[])[] {
  const executableNodes = nodes.filter((n) => n.variant !== 'note')
  const nodeIds = new Set(executableNodes.map((n) => n.id))
  const adjacency = new Map<string, string[]>()
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue
    const list = adjacency.get(edge.source) ?? []
    list.push(edge.target)
    adjacency.set(edge.source, list)
  }

  const state = new Map<string, 'visiting' | 'visited'>()
  const stack: string[] = []
  const cycles: string[][] = []
  const seenSignatures = new Set<string>()

  const dfs = (current: string): void => {
    state.set(current, 'visiting')
    stack.push(current)

    for (const next of adjacency.get(current) ?? []) {
      const nextState = state.get(next)
      if (nextState === 'visiting') {
        const cycleStart = stack.indexOf(next)
        if (cycleStart >= 0) {
          const cycle = stack.slice(cycleStart)
          const sig = [...cycle].toSorted().join('->')
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig)
            cycles.push(cycle)
          }
        }
      } else if (!nextState) {
        dfs(next)
      }
    }

    stack.pop()
    state.set(current, 'visited')
  }

  for (const node of executableNodes) {
    if (!state.has(node.id)) {
      dfs(node.id)
    }
  }

  return cycles
}

export function validateWorkflowGraph({
  nodes,
  edges,
  entryNodeTypes,
  terminalNodeTypes,
  globalVariables = [],
  getNodeOutputs,
  getContainerScopedVariables,
  extractVariableRefs,
  rules = [],
  detectCycles = true,
  checkDisconnected = true
}: ValidateWorkflowGraphOptions): readonly WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = []
  const executableNodes = nodes.filter((node) => node.variant !== 'note')
  const nodeMap = new Map<string, WorkflowNode>()
  const childrenByContainer = new Map<string, WorkflowNode[]>()
  for (const node of executableNodes) {
    nodeMap.set(node.id, node)
  }
  for (const node of executableNodes) {
    if (node.parentId && nodeMap.get(node.parentId)?.variant === 'container') {
      const list = childrenByContainer.get(node.parentId) ?? []
      list.push(node)
      childrenByContainer.set(node.parentId, list)
    }
  }

  const entryNodes =
    entryNodeTypes && entryNodeTypes.length > 0
      ? executableNodes.filter((n) => !n.parentId && entryNodeTypes.includes(n.type))
      : []

  // 1. Entry & terminal presence checks (when declared by host).
  if (entryNodeTypes && entryNodeTypes.length > 0 && entryNodes.length === 0) {
    issues.push({
      id: 'kumi-wf:missing-entry',
      severity: 'error',
      message: 'Workflow has no entry trigger node.',
      hint: `Add a ${entryNodeTypes.join(' or ')} node to start execution.`
    })
  }

  if (terminalNodeTypes && terminalNodeTypes.length > 0 && executableNodes.length > 0) {
    const hasTerminal = executableNodes.some((n) => terminalNodeTypes.includes(n.type))
    if (!hasTerminal) {
      issues.push({
        id: 'kumi-wf:missing-terminal',
        severity: 'warning',
        message: 'Workflow has no terminal output node.',
        hint: `Add a ${terminalNodeTypes.join(' or ')} node to return structured results.`
      })
    }
  }

  // 2. Connectivity & reachability checks.
  const incomingCount = new Map<string, number>()
  const outgoingCount = new Map<string, number>()
  const outgoingAdj = new Map<string, string[]>()
  for (const edge of edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue
    outgoingCount.set(edge.source, (outgoingCount.get(edge.source) ?? 0) + 1)
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1)
    const list = outgoingAdj.get(edge.source) ?? []
    list.push(edge.target)
    outgoingAdj.set(edge.source, list)
  }

  // Compute nodes reachable from entry nodes; entering a container activates its internal sub-graph.
  const reachableFromEntry = new Set<string>()
  if (entryNodes.length > 0) {
    const bfs: string[] = entryNodes.map((n) => n.id)
    for (const id of bfs) reachableFromEntry.add(id)
    while (bfs.length > 0) {
      const curr = bfs.shift()
      if (!curr) continue
      const currNode = nodeMap.get(curr)
      if (currNode?.variant === 'container') {
        for (const child of childrenByContainer.get(curr) ?? []) {
          if (!reachableFromEntry.has(child.id)) {
            reachableFromEntry.add(child.id)
            bfs.push(child.id)
          }
        }
      }
      for (const next of outgoingAdj.get(curr) ?? []) {
        if (!reachableFromEntry.has(next)) {
          reachableFromEntry.add(next)
          bfs.push(next)
        }
      }
    }
  }

  if (checkDisconnected && executableNodes.length > 1) {
    for (const node of executableNodes) {
      const inCount = incomingCount.get(node.id) ?? 0
      const outCount = outgoingCount.get(node.id) ?? 0
      const isChildOfContainer = Boolean(
        node.parentId && nodeMap.get(node.parentId)?.variant === 'container'
      )
      const isEntry = Boolean(entryNodeTypes?.includes(node.type))
      const isTerminal = Boolean(terminalNodeTypes?.includes(node.type))
      const expectsInput = (node.inputs?.length ?? 0) > 0 && !isEntry && !isChildOfContainer
      const expectsOutput = (node.outputs?.length ?? 0) > 0 && !isTerminal && !isChildOfContainer

      if (inCount === 0 && outCount === 0 && !isChildOfContainer) {
        issues.push({
          id: `kumi-wf:isolated:${node.id}`,
          severity: 'warning',
          nodeId: node.id,
          nodeTitle: node.title,
          message: `"${node.title}" is not connected to the flow.`,
          hint: 'Connect its input or output port, or remove it before publishing.'
        })
      } else if (expectsInput && inCount === 0) {
        issues.push({
          id: `kumi-wf:no-input:${node.id}`,
          severity: 'warning',
          nodeId: node.id,
          nodeTitle: node.title,
          message: `"${node.title}" has no incoming connection.`,
          hint: 'Link an upstream node output to activate this step.'
        })
      } else if (entryNodes.length > 0 && !reachableFromEntry.has(node.id)) {
        issues.push({
          id: `kumi-wf:unreachable:${node.id}`,
          severity: 'warning',
          nodeId: node.id,
          nodeTitle: node.title,
          message: `"${node.title}" is unreachable from the workflow entry.`,
          hint: 'Connect this branch downstream of an entry node.'
        })
      } else if (expectsOutput && outCount === 0) {
        issues.push({
          id: `kumi-wf:dangling-output:${node.id}`,
          severity: 'warning',
          nodeId: node.id,
          nodeTitle: node.title,
          message: `"${node.title}" output is unused.`,
          hint: 'Connect to a downstream node or terminal output.'
        })
      }
    }
  }

  // 3. Cycle detection.
  if (detectCycles) {
    const cycles = detectWorkflowCycles(executableNodes, edges)
    for (const [idx, cycle] of cycles.entries()) {
      const firstId = cycle[0]
      const firstNode = firstId ? nodeMap.get(firstId) : undefined
      const firstTitle = firstNode?.title ?? firstId ?? ''
      const closedPath = [...cycle.map((id) => nodeMap.get(id)?.title ?? id), firstTitle].join(
        ' → '
      )
      issues.push({
        id: `kumi-wf:cycle:${idx}:${firstId ?? 'unknown'}`,
        severity: 'error',
        nodeId: firstId,
        nodeTitle: firstNode?.title,
        message: `Cyclic dependency detected: ${closedPath}.`,
        hint: 'Break one edge in the cycle so the DAG terminates cleanly.'
      })
    }
  }

  // 4. Upstream variable resolution & reference integrity check.
  const knownVariableKeys = new Set<string>(globalVariables.map((v) => v.key))
  for (const node of executableNodes) {
    for (const output of resolveNodeOutputSchema(node, getNodeOutputs)) {
      knownVariableKeys.add(output.key ?? `${node.id}.${output.name}`)
    }
    if (node.variant === 'container') {
      for (const scoped of resolveContainerScopedSchema(
        node,
        getContainerScopedVariables,
        getNodeOutputs
      )) {
        knownVariableKeys.add(scoped.key ?? `${node.id}.${scoped.name}`)
      }
    }
  }

  const upstreamByNode = new Map<string, readonly WorkflowVariableDefinition[]>()
  for (const node of executableNodes) {
    const upstreamGroups = resolveUpstreamVariables({
      nodeId: node.id,
      nodes: executableNodes,
      edges,
      globalVariables,
      getNodeOutputs,
      getContainerScopedVariables
    })
    const flattened = upstreamGroups.flatMap((g) => g.variables)
    upstreamByNode.set(node.id, flattened)

    const rawRefs = extractVariableRefs
      ? extractVariableRefs(node)
      : collectTemplateRefsFromUnknown(node.data)
    const refs = Array.from(new Set(rawRefs.map((r) => r.trim()).filter(Boolean)))

    if (refs.length > 0) {
      const allowedKeys = new Set(flattened.map((v) => v.key))
      for (const refKey of refs) {
        if (!allowedKeys.has(refKey)) {
          const existsElsewhere = knownVariableKeys.has(refKey)
          issues.push({
            id: `kumi-wf:var-ref:${node.id}:${refKey}`,
            severity: 'error',
            nodeId: node.id,
            nodeTitle: node.title,
            message: existsElsewhere
              ? `Variable {{${refKey}}} is not upstream of "${node.title}".`
              : `Unknown variable reference {{${refKey}}} in "${node.title}".`,
            hint: existsElsewhere
              ? 'Connect the referenced node upstream before reading its outputs.'
              : 'Pick an available variable using the {x} picker.'
          })
        }
      }
    }
  }

  // 5. Custom host rules.
  for (const rule of rules) {
    const extra = rule({
      nodes: executableNodes,
      edges,
      upstreamByNode,
      knownVariableKeys
    })
    for (const issue of extra) {
      issues.push(issue)
    }
  }

  // Sort errors before warnings while preserving relative order.
  return issues.toSorted((a, b) => {
    if (a.severity === b.severity) return 0
    return a.severity === 'error' ? -1 : 1
  })
}

function getAncestorContainers(
  nodeId: string,
  nodeMap: ReadonlyMap<string, WorkflowNode>
): readonly WorkflowNode[] {
  const chain: WorkflowNode[] = []
  const visited = new Set<string>([nodeId])
  let current = nodeMap.get(nodeId)
  while (current?.parentId) {
    if (visited.has(current.parentId)) break
    visited.add(current.parentId)
    const parent = nodeMap.get(current.parentId)
    if (!parent || parent.variant !== 'container') break
    chain.push(parent)
    current = parent
  }
  return chain.toReversed()
}

function resolveContainerScopedSchema(
  container: WorkflowNode,
  getContainerScopedVariables?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[],
  getNodeOutputs?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
): readonly WorkflowNodeOutputSchema[] {
  if (getContainerScopedVariables) {
    return getContainerScopedVariables(container)
  }
  if (container.scopedVariables && container.scopedVariables.length > 0) {
    return container.scopedVariables
  }
  const fromData = readScopedVariablesFromData(container.data)
  if (fromData.length > 0) {
    return fromData
  }
  return resolveNodeOutputSchema(container, getNodeOutputs)
}

function readScopedVariablesFromData(data: unknown): readonly WorkflowNodeOutputSchema[] {
  if (typeof data !== 'object' || data === null || !('scopedVariables' in data)) return []
  const raw = data.scopedVariables
  if (!Array.isArray(raw)) return []
  const result: WorkflowNodeOutputSchema[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    if (!('name' in item) || typeof item.name !== 'string' || !item.name.trim()) continue
    const rawType = 'type' in item && typeof item.type === 'string' ? item.type : 'any'
    const rawKey = 'key' in item && typeof item.key === 'string' ? item.key : undefined
    const rawLabel = 'label' in item && typeof item.label === 'string' ? item.label : undefined
    const rawDesc =
      'description' in item && typeof item.description === 'string' ? item.description : undefined
    result.push({
      name: item.name,
      key: rawKey,
      label: rawLabel,
      type: normalizePortDataType(rawType),
      description: rawDesc
    })
  }
  return result
}

function hydrateVariableValue(
  variable: WorkflowVariableDefinition,
  runtimeValues?: Readonly<Record<string, unknown>>,
  overriddenKeys?: ReadonlySet<string>
): WorkflowVariableDefinition {
  const hasRuntime = runtimeValues !== undefined && Object.hasOwn(runtimeValues, variable.key)
  const overridden = overriddenKeys?.has(variable.key) ?? variable.overridden
  if (!hasRuntime && overridden === variable.overridden) return variable
  return {
    ...variable,
    value: hasRuntime ? runtimeValues[variable.key] : variable.value,
    overridden
  }
}

function resolveNodeOutputSchema(
  node: WorkflowNode,
  getNodeOutputs?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
): readonly WorkflowNodeOutputSchema[] {
  if (getNodeOutputs) {
    return getNodeOutputs(node)
  }
  if (node.outputsSchema) {
    return node.outputsSchema
  }
  if (!node.outputs || node.outputs.length === 0) return []
  return node.outputs.map((port) => ({
    name: port.id,
    label: port.label ?? port.id,
    type: normalizePortDataType(port.dataType)
  }))
}

function normalizePortDataType(dataType?: string): WorkflowNodeOutputSchema['type'] {
  switch (dataType) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'object':
    case 'array':
    case 'file':
      return dataType
    default:
      return 'any'
  }
}

function collectTemplateRefsFromUnknown(
  value: unknown,
  seen = new WeakSet<object>()
): readonly string[] {
  const refs: string[] = []
  const unique = new Set<string>()

  const visit = (current: unknown): void => {
    if (typeof current === 'string') {
      const localBindings = new Set<string>()
      for (const match of current.matchAll(
        /\{%-?\s*for\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*)\s+in\b/g
      )) {
        for (const rawName of (match[1] ?? '').split(',')) {
          const name = rawName.trim()
          if (name) localBindings.add(name)
        }
      }
      for (const match of current.matchAll(/\{%-?\s*set\s+([A-Za-z_][\w]*)\s*=/g)) {
        const name = match[1]?.trim()
        if (name) localBindings.add(name)
      }
      for (const key of extractTemplateVariables(current)) {
        const rootKey = key.split('.')[0] ?? key
        if (localBindings.has(key) || localBindings.has(rootKey)) continue
        if (!unique.has(key)) {
          unique.add(key)
          refs.push(key)
        }
      }
      return
    }
    if (typeof current !== 'object' || current === null) return
    if (seen.has(current)) return
    seen.add(current)
    if (Array.isArray(current)) {
      for (const item of current) visit(item)
      return
    }
    for (const val of Object.values(current)) {
      visit(val)
    }
  }

  visit(value)
  return refs
}
