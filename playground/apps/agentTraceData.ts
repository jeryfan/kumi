// Realistic hierarchical execution traces for Agent Studio runs (playground-only).
import type { TraceSpan } from '@jeryfan/kumi/trace-viewer'

export function createInitialAgentTrace(model: string): readonly TraceSpan[] {
  return [
    {
      id: 'span-run',
      name: 'agent.turn',
      service: 'kumi-agent',
      kind: 'agent',
      status: 'ok',
      startMs: 0,
      durationMs: 2140,
      attributes: {
        model,
        workspace: 'jeryfan/kumi',
        isolation: 'strict-layer-dag',
        streaming: true
      },
      input: {
        prompt:
          'Audit how Kumi isolates dark-mode portals across nested scopes and link the relevant architecture doc.'
      },
      output: {
        status: 'complete',
        artifactId: 'file-architecture-notes',
        citations: ['src/provider/KumiProvider.tsx', 'src/adapters/Portal.tsx']
      },
      events: [
        { name: 'turn.started', timestampMs: 0, level: 'info' },
        { name: 'artifact.attached', timestampMs: 2090, level: 'info' }
      ]
    },
    {
      id: 'span-plan',
      parentId: 'span-run',
      name: 'llm.plan_and_reason',
      service: model,
      kind: 'llm',
      status: 'ok',
      startMs: 18,
      durationMs: 640,
      tokens: { input: 980, output: 214, total: 1194 },
      costUsd: 0.0041,
      attributes: { temperature: 0.2, thinkingBudget: 1024 },
      input: {
        system: 'Verify architecture invariants against repository source before answering.',
        tools: ['search_workspace', 'verify_boundaries']
      },
      output: {
        nextTools: ['search_workspace', 'verify_boundaries']
      },
      events: [{ name: 'reasoning.token_first', timestampMs: 142, level: 'info' }]
    },
    {
      id: 'span-retrieve',
      parentId: 'span-run',
      name: 'retrieval.architecture_index',
      service: 'docs-index',
      kind: 'retrieval',
      status: 'ok',
      startMs: 668,
      durationMs: 145,
      attributes: { index: 'kumi-docs-v2', topK: 4, minScore: 0.78 },
      input: { query: 'nested KumiProvider portal host dark mode scope' },
      output: {
        chunks: [
          { path: 'docs/architecture/layering-and-api.md', score: 0.94 },
          { path: 'docs/architecture/styling-and-theming.md', score: 0.89 }
        ]
      }
    },
    {
      id: 'span-tool-search',
      parentId: 'span-run',
      name: 'tool.search_workspace',
      service: 'workspace-fs',
      kind: 'tool',
      status: 'ok',
      startMs: 675,
      durationMs: 184,
      attributes: { matches: 4, scannedFiles: 165 },
      input: {
        query: 'data-kumi-portal-host',
        paths: ['src/provider/', 'src/adapters/']
      },
      output: {
        matches: 4,
        files: ['src/provider/KumiProvider.tsx', 'src/adapters/Portal.tsx']
      }
    },
    {
      id: 'span-tool-boundaries',
      parentId: 'span-run',
      name: 'tool.verify_boundaries',
      service: 'node-gate',
      kind: 'guardrail',
      status: 'ok',
      startMs: 872,
      durationMs: 228,
      attributes: { script: 'scripts/check-boundaries.mjs', violations: 0 },
      input: { command: 'pnpm run check:boundaries' },
      output: {
        status: 'OK',
        domains: ['shell', 'viewers', 'editors', 'ai'],
        violations: 0
      },
      events: [{ name: 'gate.passed', timestampMs: 1094, level: 'info' }]
    },
    {
      id: 'span-synth',
      parentId: 'span-run',
      name: 'llm.synthesize_answer',
      service: model,
      kind: 'llm',
      status: 'ok',
      startMs: 1118,
      durationMs: 1012,
      tokens: { input: 2480, output: 462, total: 2942 },
      costUsd: 0.0114,
      attributes: { temperature: 0.2, stream: true, finishReason: 'stop' },
      input: {
        contextFiles: ['src/provider/KumiProvider.tsx', 'src/adapters/Portal.tsx'],
        artifactLinked: 'Architecture Notes.md'
      },
      output: {
        format: 'markdown',
        codeBlocks: 1,
        artifacts: ['file-architecture-notes']
      },
      events: [
        { name: 'stream.first_token', timestampMs: 1295, level: 'info' },
        { name: 'stream.completed', timestampMs: 2124, level: 'info' }
      ]
    }
  ]
}

export function createTurnTrace(
  runId: string,
  model: string,
  promptText: string,
  artifactTitle: string
): readonly TraceSpan[] {
  const rootId = `span-${runId}-root`
  return [
    {
      id: rootId,
      name: 'agent.turn',
      service: 'kumi-agent',
      kind: 'agent',
      status: 'ok',
      startMs: 0,
      durationMs: 1680,
      attributes: { model, streaming: true },
      input: { prompt: promptText },
      output: { artifact: artifactTitle, status: 'complete' }
    },
    {
      id: `span-${runId}-reason`,
      parentId: rootId,
      name: 'llm.plan_and_reason',
      service: model,
      kind: 'llm',
      status: 'ok',
      startMs: 14,
      durationMs: 420,
      tokens: { input: 840, output: 165, total: 1005 },
      costUsd: 0.0034
    },
    {
      id: `span-${runId}-tool`,
      parentId: rootId,
      name: 'tool.inspect_artifact',
      service: 'workspace-fs',
      kind: 'tool',
      status: 'ok',
      startMs: 446,
      durationMs: 210,
      attributes: { target: artifactTitle },
      input: { file: artifactTitle },
      output: { resolved: true, artifact: artifactTitle }
    },
    {
      id: `span-${runId}-synth`,
      parentId: rootId,
      name: 'llm.synthesize_answer',
      service: model,
      kind: 'llm',
      status: 'ok',
      startMs: 672,
      durationMs: 998,
      tokens: { input: 1920, output: 390, total: 2310 },
      costUsd: 0.0092,
      attributes: { finishReason: 'stop', stream: true }
    }
  ]
}
