// Interactive showcase demos for FileViewer (all 10 plugins), LogViewer, JsonViewer, and TraceViewer (playground-only).
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'
import { TraceViewer, type TraceSpan } from '@jeryfan/kumi/trace-viewer'
import { FileViewer, type ViewerResource, type ViewerToolbarVariant } from '@jeryfan/kumi/viewer'
import { Plus, Upload } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { useStudioSettings } from '../studioSettings.js'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 1. FileViewer (10 registered format plugins + local PDF/DOCX/PPTX/XLSX/ZIP)
 * ========================================================================== */

const BUILTIN_SAMPLES: readonly {
  readonly id: string
  readonly label: string
  readonly resource: ViewerResource
}[] = [
  {
    id: 'md',
    label: 'Markdown',
    resource: {
      id: 'sample-md',
      name: 'architecture.md',
      mimeType: 'text/markdown',
      source: {
        kind: 'text',
        text: `# @jeryfan/kumi Architecture\n\n> Strict 3-layer DAG (**L0 → L1 → L2**) with zero \`!important\` and zero global CSS pollution.\n\n## Layer Responsibilities\n\n| Layer | Scope | Rules |\n| :--- | :--- | :--- |\n| **L0** | \`themes\`, \`utils\` | Pure TypeScript, Server-Safe |\n| **L1** | \`adapters\`, \`provider\` | Sole \`@base-ui/react\` import boundary |\n| **L2** | 27 components across 4 domains | Out-of-the-box without \`<KumiProvider>\` |\n\n\`\`\`ts\nimport { createThemeVariables } from '@jeryfan/kumi/themes'\nconst vars = createThemeVariables({ accent: '#262522', ring: '#5b6b82' })\n\`\`\`\n`
      }
    }
  },
  {
    id: 'mmd',
    label: 'Mermaid',
    resource: {
      id: 'sample-mmd',
      name: 'layers.mmd',
      mimeType: 'text/vnd.mermaid',
      source: {
        kind: 'text',
        text: `flowchart LR\n  L0["L0: themes & utils (Server-Safe)"] --> L1["L1: adapters & KumiProvider"]\n  L1 --> Shell["L2: Shell (8)"]\n  L1 --> Viewers["L2: Viewers (12)"]\n  L1 --> Editors["L2: Editors (6)"]\n  L1 --> AI["L2: AI Suite (1)"]\n`
      }
    }
  },
  {
    id: 'ipynb',
    label: 'Notebook',
    resource: {
      id: 'sample-ipynb',
      name: 'token-budget.ipynb',
      mimeType: 'application/x-ipynb+json',
      source: {
        kind: 'text',
        text: JSON.stringify({
          nbformat: 4,
          nbformat_minor: 5,
          metadata: { kernelspec: { display_name: 'Python 3', language: 'python' } },
          cells: [
            {
              cell_type: 'markdown',
              source: ['## Token Budget Benchmark\n', 'Evaluates tree-shaken gzip budgets.']
            },
            {
              cell_type: 'code',
              execution_count: 1,
              source: [
                "budgets = {'themes': 470, 'sanitize': 1304}\n",
                'for k, v in budgets.items():\n',
                '    print(f"{k}: {v} B gzip")'
              ],
              outputs: [
                {
                  output_type: 'stream',
                  name: 'stdout',
                  text: ['themes: 470 B gzip\n', 'sanitize: 1304 B gzip\n']
                }
              ]
            }
          ]
        })
      }
    }
  },
  {
    id: 'json',
    label: 'JSON',
    resource: {
      id: 'sample-json',
      name: 'manifest.json',
      mimeType: 'application/json',
      source: {
        kind: 'text',
        text: JSON.stringify(
          {
            name: '@jeryfan/kumi',
            version: '0.1.0',
            domains: { shell: 8, viewers: 12, editors: 6, ai: 1 },
            themes: ['neutral', 'warm-paper', 'celadon', 'matcha', 'lavender', 'amber'],
            verifyPackChecks: 7
          },
          null,
          2
        )
      }
    }
  },
  {
    id: 'svg',
    label: 'SVG',
    resource: {
      id: 'sample-svg',
      name: 'diagram.svg',
      mimeType: 'image/svg+xml',
      source: {
        kind: 'text',
        text: `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220" viewBox="0 0 420 220"><rect width="420" height="220" rx="16" fill="#f7f6f3" stroke="#d8d4cb"/><rect x="28" y="34" width="108" height="152" rx="10" fill="#ffffff" stroke="#e4e0d8"/><rect x="150" y="34" width="242" height="152" rx="10" fill="#ffffff" stroke="#e4e0d8"/><circle cx="56" cy="64" r="10" fill="#262522"/><rect x="76" y="59" width="44" height="10" rx="5" fill="#d8d4cb"/><rect x="174" y="62" width="160" height="14" rx="7" fill="#4b718a" opacity="0.22"/><rect x="174" y="92" width="194" height="10" rx="5" fill="#e4e0d8"/><rect x="174" y="114" width="146" height="10" rx="5" fill="#e4e0d8"/></svg>`
      }
    }
  },
  {
    id: 'html',
    label: 'HTML Sandbox',
    resource: {
      id: 'sample-html',
      name: 'sanitized.html',
      mimeType: 'text/html',
      source: {
        kind: 'text',
        text: `<!doctype html><html><body style="font-family:system-ui;padding:24px;color:#1f1f1d"><h2>Sanitized HTML Preview</h2><p>Scripts and unsafe protocols are stripped by <code>@jeryfan/kumi/viewer/sanitize</code>.</p><script>alert('blocked')</script></body></html>`
      }
    }
  }
]

export function FileViewerDemo(): ReactNode {
  const { settings } = useStudioSettings()
  const registry = useMemo(
    () => getPlaygroundViewerRegistry(settings.language),
    [settings.language]
  )
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedId, setSelectedId] = useState(BUILTIN_SAMPLES[0].id)
  const [localResource, setLocalResource] = useState<ViewerResource | null>(null)
  const [toolbarMode, setToolbarMode] = useState<ViewerToolbarVariant | false>('default')
  const [rail, setRail] = useState(true)

  const activeResource = useMemo(() => {
    if (selectedId === 'local' && localResource) return localResource
    return BUILTIN_SAMPLES.find((s) => s.id === selectedId)?.resource ?? BUILTIN_SAMPLES[0].resource
  }, [selectedId, localResource])

  const handleFileChange = (file: File | undefined) => {
    if (!file) return
    setLocalResource({
      id: `local-${file.name}-${file.lastModified}`,
      name: file.name,
      mimeType: file.type || undefined,
      size: file.size,
      source: { kind: 'blob', blob: file }
    })
    setSelectedId('local')
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {BUILTIN_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => setSelectedId(sample.id)}
              className={selectedId === sample.id ? CTRL_BTN_ACTIVE : CTRL_BTN}
            >
              {sample.label}
            </button>
          ))}
          {localResource ? (
            <button
              type="button"
              onClick={() => setSelectedId('local')}
              className={selectedId === 'local' ? CTRL_BTN_ACTIVE : CTRL_BTN}
            >
              {localResource.name}
            </button>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.xlsx,.csv,.zip,.md,.mmd,.ipynb,.json,.svg,.html,.txt,.ts,.tsx,.png,.jpg,.webp"
            className="hidden"
            onChange={(ev) => {
              handleFileChange(ev.target.files?.[0])
              ev.target.value = ''
            }}
          />
          <button type="button" onClick={() => fileInputRef.current?.click()} className={CTRL_BTN}>
            <Upload size={12} />
            <span>Open Local PDF / DOCX / PPTX / XLSX / ZIP</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {(['default', 'embedded', false] as const).map((mode) => (
            <button
              key={String(mode)}
              type="button"
              onClick={() => setToolbarMode(mode)}
              className={toolbarMode === mode ? CTRL_BTN_ACTIVE : CTRL_BTN}
            >
              toolbar: {String(mode)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRail((v) => !v)}
            className={rail ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            rail: {rail ? 'on' : 'off'}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <FileViewer
          resource={activeResource}
          registry={registry}
          toolbar={toolbarMode}
          rail={rail}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 2. LogViewer
 * ========================================================================== */

const INITIAL_LOGS: readonly LogEntry[] = [
  {
    id: 'l1',
    timestamp: '2026-12-24T09:00:01.102Z',
    level: 'info',
    source: 'vite',
    message: 'Derived 39 library entries from package.json#exports'
  },
  {
    id: 'l2',
    timestamp: '2026-12-24T09:00:01.480Z',
    level: 'success',
    source: 'check-boundaries',
    message: '224 code files and 31 CSS files scanned with 0 violations',
    durationMs: 92
  },
  {
    id: 'l3',
    timestamp: '2026-12-24T09:00:02.012Z',
    level: 'debug',
    source: 'verify-pack',
    message: 'Packing isolated Node16 / NodeNext / Bundler sandboxes',
    details: { sandboxes: 11, skipLibCheck: false, peerDeps: 'zero-optional' }
  },
  {
    id: 'l4',
    timestamp: '2026-12-24T09:00:03.245Z',
    level: 'warn',
    source: 'rolldown',
    message: 'Playground vendor-pdf chunk exceeds 400 kB (lazy-loaded on PDF open)',
    count: 2
  },
  {
    id: 'l5',
    timestamp: '2026-12-24T09:00:04.010Z',
    level: 'error',
    source: 'sanitizer',
    message: 'Stripped javascript: URI in untrusted HTML test vector',
    details: { attr: 'href', protocol: 'javascript:', action: 'removed' }
  }
]

export function LogViewerDemo(): ReactNode {
  const [entries, setEntries] = useState<readonly LogEntry[]>(INITIAL_LOGS)
  const seqRef = useRef(6)

  const appendLog = () => {
    const idx = seqRef.current++
    const levels = ['info', 'success', 'debug', 'warn', 'error'] as const
    const level = levels[idx % levels.length]
    setEntries((prev) => [
      ...prev,
      {
        id: `l-${idx}`,
        timestamp: new Date().toISOString(),
        level,
        source: level === 'error' ? 'tsc' : 'vitest',
        message: `Live appended log line #${idx} — verifying auto-follow scroll lock.`,
        durationMs: 12 + (idx % 7) * 9,
        details: idx % 2 === 0 ? { runId: `run-${idx}`, passed: true } : undefined
      }
    ])
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={appendLog} className={CTRL_BTN}>
          <Plus size={12} />
          <span>Append Live Entry</span>
        </button>
        <span className="text-xs text-kumi-fg-muted">{entries.length} entries</span>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <LogViewer entries={entries} onClear={() => setEntries([])} className="h-full border-0" />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. JsonViewer
 * ========================================================================== */

const SAMPLE_JSON_PAYLOAD = {
  package: '@jeryfan/kumi',
  version: '0.1.0',
  architecture: {
    layers: ['L0: utils/themes', 'L1: adapters/provider', 'L2: components'],
    zeroImportantCss: true,
    baseUiIsolatedToAdapters: true
  },
  gates: {
    vitest: { files: 41, tests: 794, status: 'pass' },
    verifyPack: { checks: 7, sandboxes: 11, gzipBudgets: { themes: 470, sanitize: 1304 } }
  },
  presets: [
    { id: 'neutral', ring: '#4b718a' },
    { id: 'warm-paper', ring: '#5b6b82' },
    { id: 'celadon', ring: '#46747a' }
  ]
}

export function JsonViewerDemo(): ReactNode {
  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <JsonViewer
          value={SAMPLE_JSON_PAYLOAD}
          rootName="kumi.release.json"
          defaultExpandDepth={3}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. TraceViewer
 * ========================================================================== */

const SAMPLE_SPANS: readonly TraceSpan[] = [
  {
    id: 'root',
    parentId: null,
    name: 'release-pipeline',
    service: 'ci-runner',
    kind: 'workflow',
    status: 'ok',
    startMs: 0,
    durationMs: 1420,
    tokens: { input: 2400, output: 860, total: 3260 },
    costUsd: 0.0142,
    attributes: { branch: 'main', node: '22.x' }
  },
  {
    id: 's1',
    parentId: 'root',
    name: 'check-boundaries & check-craft',
    service: 'ast-linter',
    kind: 'guardrail',
    status: 'ok',
    startMs: 40,
    durationMs: 210,
    input: { files: 224 },
    output: { violations: 0 }
  },
  {
    id: 's2',
    parentId: 'root',
    name: 'vite-build + tsc -b',
    service: 'compiler',
    kind: 'tool',
    status: 'ok',
    startMs: 260,
    durationMs: 640,
    input: { projects: ['tsconfig.json', 'tsconfig.node.json', 'tsconfig.worker.json'] },
    output: { entries: 39 }
  },
  {
    id: 's3',
    parentId: 's2',
    name: 'emit-dts-declarations',
    service: 'tsc',
    kind: 'custom',
    status: 'ok',
    startMs: 310,
    durationMs: 390
  },
  {
    id: 's4',
    parentId: 'root',
    name: 'verify-pack isolated sandboxes',
    service: 'pack-verifier',
    kind: 'retrieval',
    status: 'ok',
    startMs: 920,
    durationMs: 480,
    output: { matrix: '24 subpaths x 3 moduleResolution', optionalSandboxes: 11 }
  }
]

export function TraceViewerDemo(): ReactNode {
  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <TraceViewer
          spans={SAMPLE_SPANS}
          defaultSelectedSpanId="s2"
          showCriticalPath
          renderPayload={(payload) => (
            <JsonViewer value={payload} defaultExpandDepth={2} className="border-0" />
          )}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}
