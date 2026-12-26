// Interactive showcase demos for FileViewer (all 10 plugins including CSV & ZIP), LogViewer, JsonViewer, and TraceViewer (playground-only).
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'
import { TraceViewer, type TraceSpan } from '@jeryfan/kumi/trace-viewer'
import { FileViewer, type ViewerResource, type ViewerToolbarVariant } from '@jeryfan/kumi/viewer'
import { Activity, PanelLeft, Plus, Upload } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { useStudioSettings } from '../studioSettings.js'

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'
const SEG_TRACK =
  'inline-flex shrink-0 items-center rounded-md border border-kumi-border/50 bg-kumi-surface-subtle/80 p-0.5'
const SEG_ITEM = `h-6 rounded-[4px] px-2 text-[11px] font-medium transition-all ${SOFT_FOCUS}`
const SEG_ACTIVE = `${SEG_ITEM} bg-kumi-surface text-kumi-fg shadow-xs`
const SEG_IDLE = `${SEG_ITEM} text-kumi-fg-muted hover:text-kumi-fg`
const GHOST_TOGGLE = `inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${SOFT_FOCUS}`

/* ============================================================================
 * Minimal Store-Mode PKZIP Builder (for offline ArchiveViewer sample)
 * ========================================================================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    const idx = (crc ^ (bytes[i] ?? 0)) & 0xff
    crc = (CRC32_TABLE[idx] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildStoreZip(
  files: readonly { readonly path: string; readonly content: string }[]
): Uint8Array {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.path)
    const dataBytes = encoder.encode(file.content)
    const sum = crc32(dataBytes)

    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint32(14, sum, true)
    lv.setUint32(18, dataBytes.length, true)
    lv.setUint32(22, dataBytes.length, true)
    lv.setUint16(26, nameBytes.length, true)
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, dataBytes)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint32(16, sum, true)
    cv.setUint32(20, dataBytes.length, true)
    cv.setUint32(24, dataBytes.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centralParts.push(central)

    offset += localHeader.length + dataBytes.length
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const totalSize = offset + centralSize + eocd.length
  const out = new Uint8Array(totalSize)
  let cursor = 0
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

const SAMPLE_ARCHIVE_BYTES = buildStoreZip([
  {
    path: 'kumi-release/README.md',
    content:
      '# @jeryfan/kumi Release Bundle\n\nIncludes verified ESM bundles, CSS layers, and TypeScript declarations.\n'
  },
  {
    path: 'kumi-release/manifest.json',
    content: JSON.stringify(
      {
        package: '@jeryfan/kumi',
        version: '0.1.0',
        entries: 39,
        sandboxesVerified: 11
      },
      null,
      2
    )
  },
  {
    path: 'kumi-release/themes/warm-paper.css',
    content:
      '@layer theme.kumi {\n  :root {\n    --kumi-bg: #f8f7f5;\n    --kumi-ring: #5b6b82;\n  }\n}\n'
  }
])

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
        text: `# @jeryfan/kumi Architecture\n\n> Strict 3-layer DAG (**L0 → L1 → L2**) with zero \`!important\` and zero global CSS pollution.\n\n## Release Verification Checklist\n\n- [x] Zero \`!important\` and zero global resets across all CSS layers\n- [x] Spinner-only loading states with sr-only accessibility labels\n- [x] Strict 4-tier light/dark cascades for nested theme scopes\n- [ ] Publish v0.2.0 to npm registry\n\n## Layer Responsibilities\n\n| Layer | Scope | Rules |\n| :--- | :--- | :--- |\n| **L0** | \`themes\`, \`utils\` | Pure TypeScript, Server-Safe |\n| **L1** | \`adapters\`, \`provider\` | Sole \`@base-ui/react\` import boundary |\n| **L2** | 27 components across 4 domains | Out-of-the-box without \`<KumiProvider>\` |\n\n\`\`\`ts\nimport { createThemeVariables } from '@jeryfan/kumi/themes'\nconst vars = createThemeVariables({ accent: '#262522', ring: '#5b6b82' })\n\`\`\`\n`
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
    id: 'csv',
    label: 'CSV',
    resource: {
      id: 'sample-csv',
      name: 'q4-bundle-budgets.csv',
      mimeType: 'text/csv',
      source: {
        kind: 'text',
        text: [
          'Subpath,Domain,Optional Peers,Gzip (Bytes),Status',
          '@jeryfan/kumi/themes,L0,None,470,Pass',
          '@jeryfan/kumi/viewer/sanitize,viewers,None,1304,Pass',
          '@jeryfan/kumi/tab-group,shell,None,6820,Pass',
          '@jeryfan/kumi/panel-group,shell,None,9410,Pass',
          '@jeryfan/kumi/command-palette,shell,None,7120,Pass',
          '@jeryfan/kumi/element-picker,shell,None,4860,Pass',
          '@jeryfan/kumi/image-annotator,viewers,None,9140,Pass',
          '@jeryfan/kumi/canvas,editors,None,18920,Pass',
          '@jeryfan/kumi/ai,ai,None,14210,Pass'
        ].join('\n')
      }
    }
  },
  {
    id: 'zip',
    label: 'ZIP',
    resource: {
      id: 'sample-zip',
      name: 'kumi-release-bundle.zip',
      mimeType: 'application/zip',
      size: SAMPLE_ARCHIVE_BYTES.byteLength,
      source: {
        kind: 'bytes',
        bytes: SAMPLE_ARCHIVE_BYTES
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
            },
            {
              cell_type: 'code',
              execution_count: 2,
              source: ['assert budgets["themes"] < 300, "Budget tightened"'],
              outputs: [
                {
                  output_type: 'error',
                  ename: 'AssertionError',
                  evalue: 'Budget tightened (470 B >= 300 B)',
                  traceback: [
                    'AssertionError: Budget tightened (470 B >= 300 B)',
                    '  at cell [2], line 1'
                  ]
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
    label: 'HTML',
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
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-kumi-border/65 bg-kumi-surface/75 px-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <div role="tablist" aria-label="Sample files" className={SEG_TRACK}>
            {BUILTIN_SAMPLES.map((sample) => {
              const active = selectedId === sample.id
              return (
                <button
                  key={sample.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedId(sample.id)}
                  className={active ? SEG_ACTIVE : SEG_IDLE}
                >
                  {sample.label}
                </button>
              )
            })}
            {localResource ? (
              <button
                type="button"
                role="tab"
                aria-selected={selectedId === 'local'}
                onClick={() => setSelectedId('local')}
                className={selectedId === 'local' ? SEG_ACTIVE : SEG_IDLE}
              >
                {localResource.name}
              </button>
            ) : null}
          </div>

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
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Open local file"
            className={`${GHOST_TOGGLE} text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg`}
          >
            <Upload size={11.5} aria-hidden="true" />
            <span>Open</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div role="group" aria-label="Toolbar variant" className={SEG_TRACK}>
            {(
              [
                ['default', 'Default'],
                ['embedded', 'Embedded'],
                [false, 'Off']
              ] as const
            ).map(([mode, label]) => (
              <button
                key={String(mode)}
                type="button"
                aria-pressed={toolbarMode === mode}
                onClick={() => setToolbarMode(mode)}
                className={toolbarMode === mode ? SEG_ACTIVE : SEG_IDLE}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={rail}
            onClick={() => setRail((v) => !v)}
            title="Toggle document rail"
            className={`${GHOST_TOGGLE} ${
              rail
                ? 'bg-kumi-surface-subtle text-kumi-fg'
                : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <PanelLeft size={12} aria-hidden="true" />
            <span>Rail</span>
          </button>
        </div>
      </div>

      <FileViewer
        resource={activeResource}
        registry={registry}
        toolbar={toolbarMode}
        rail={rail}
        className="min-h-0 flex-1 border-0 rounded-none"
      />
    </div>
  )
}

/* ============================================================================
 * 2. LogViewer
 * ========================================================================== */

const LOG_TEMPLATES: readonly {
  readonly level: LogEntry['level']
  readonly source: string
  readonly message: string
  readonly details?: Record<string, unknown>
}[] = [
  {
    level: 'info',
    source: 'vite',
    message: 'Derived 39 library entries from package.json#exports'
  },
  {
    level: 'success',
    source: 'check-boundaries',
    message: '225 code files and 31 CSS files scanned with 0 violations'
  },
  {
    level: 'debug',
    source: 'verify-pack',
    message: 'Packing isolated Node16 / NodeNext / Bundler sandboxes',
    details: { sandboxes: 11, skipLibCheck: false, peerDeps: 'zero-optional' }
  },
  {
    level: 'warn',
    source: 'rolldown',
    message: 'Playground vendor-pdf chunk exceeds 400 kB (lazy-loaded on PDF open)'
  },
  {
    level: 'error',
    source: 'sanitizer',
    message: 'Stripped javascript: URI in untrusted HTML test vector',
    details: { attr: 'href', protocol: 'javascript:', action: 'removed' }
  },
  {
    level: 'info',
    source: 'vitest',
    message: 'Executed jsdom suite with strict afterEach(cleanup) hygiene'
  },
  {
    level: 'debug',
    source: 'oxlint',
    message: 'Checked 148 rules with --deny-warnings in 318ms',
    details: { warnings: 0, errors: 0, threads: 4 }
  },
  {
    level: 'success',
    source: 'tsc',
    message: 'Composite builds passed for browser, node, and worker configs'
  }
]

const INITIAL_LOGS: readonly LogEntry[] = Array.from({ length: 36 }, (_, idx) => {
  const tpl = LOG_TEMPLATES[idx % LOG_TEMPLATES.length]
  const sec = String(idx % 60).padStart(2, '0')
  const ms = String((idx * 137) % 999).padStart(3, '0')
  return {
    id: `l-${idx + 1}`,
    timestamp: `2026-12-24T09:00:${sec}.${ms}Z`,
    level: tpl.level,
    source: tpl.source,
    message: `[#${String(idx + 1).padStart(2, '0')}] ${tpl.message}`,
    durationMs: 14 + ((idx * 29) % 210),
    count: idx % 7 === 3 ? 2 : undefined,
    details: tpl.details
  }
})

export function LogViewerDemo(): ReactNode {
  const [entries, setEntries] = useState<readonly LogEntry[]>(INITIAL_LOGS)
  const seqRef = useRef(INITIAL_LOGS.length + 1)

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
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <LogViewer
        entries={entries}
        onClear={() => setEntries([])}
        toolbarEnd={
          <button
            type="button"
            onClick={appendLog}
            className={`${GHOST_TOGGLE} text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg`}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Append</span>
          </button>
        }
        className="h-full border-0 rounded-none"
      />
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
    baseUiIsolatedToAdapters: true,
    nestedDarkCascades: 4
  },
  telemetry: {
    workflowRunId: 'wf-run-9104',
    model: 'claude-sonnet-4',
    usage: { promptTokens: 412, completionTokens: 288, totalTokens: 700, costUsd: 0.0046 },
    latencyMs: { p50: 184, p95: 420, p99: 684 }
  },
  gates: {
    vitest: { files: 41, tests: 800, status: 'pass' },
    verifyPack: { checks: 7, sandboxes: 11, gzipBudgets: { themes: 470, sanitize: 1304 } }
  },
  presets: [
    { id: 'neutral', ring: '#4b718a' },
    { id: 'warm-paper', ring: '#5b6b82' },
    { id: 'celadon', ring: '#46747a' },
    { id: 'matcha', ring: '#547359' }
  ]
}

export function JsonViewerDemo(): ReactNode {
  const [corrupted, setCorrupted] = useState(false)

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <JsonViewer
        value={corrupted ? '{"package": "@jeryfan/kumi", broken: }' : SAMPLE_JSON_PAYLOAD}
        rootName="kumi.release.json"
        defaultExpandDepth={3}
        toolbarEnd={
          <div role="group" aria-label="Payload validity" className={SEG_TRACK}>
            <button
              type="button"
              aria-pressed={!corrupted}
              onClick={() => setCorrupted(false)}
              className={!corrupted ? SEG_ACTIVE : SEG_IDLE}
            >
              Valid
            </button>
            <button
              type="button"
              aria-pressed={corrupted}
              onClick={() => setCorrupted(true)}
              className={corrupted ? SEG_ACTIVE : SEG_IDLE}
            >
              Invalid
            </button>
          </div>
        }
        className="h-full border-0 rounded-none"
      />
    </div>
  )
}

/* ============================================================================
 * 4. TraceViewer
 * ========================================================================== */

const BASE_SPANS: readonly TraceSpan[] = [
  {
    id: 'root',
    parentId: null,
    name: 'support-triage-workflow',
    service: 'orchestrator',
    kind: 'workflow',
    status: 'ok',
    startMs: 0,
    durationMs: 1680,
    tokens: { input: 2400, output: 860, total: 3260 },
    costUsd: 0.0142,
    attributes: { env: 'eu-west-1', tier: 'enterprise', version: '2026.12' }
  },
  {
    id: 's1',
    parentId: 'root',
    name: 'guardrail.pii-redact',
    service: 'safety-filter',
    kind: 'guardrail',
    status: 'ok',
    startMs: 18,
    durationMs: 96,
    input: { fields: ['query', 'tier'] },
    output: { redactedCount: 0, clean: true }
  },
  {
    id: 's2',
    parentId: 'root',
    name: 'knowledge.vector-search',
    service: 'rag-index',
    kind: 'retrieval',
    status: 'ok',
    startMs: 120,
    durationMs: 245,
    input: { topK: 4, namespace: 'sla-runbooks' },
    output: { hits: 4, topScore: 0.94 }
  },
  {
    id: 's3',
    parentId: 'root',
    name: 'llm.intent-classifier',
    service: 'anthropic-gateway',
    kind: 'llm',
    status: 'ok',
    startMs: 380,
    durationMs: 684,
    tokens: { input: 1620, output: 440, total: 2060 },
    costUsd: 0.0091,
    attributes: { model: 'claude-sonnet-4', temperature: 0.3 },
    events: [
      { name: 'first-token', timestampMs: 512, attributes: { ttftMs: 132 } },
      { name: 'json-schema-validated', timestampMs: 1058 }
    ]
  },
  {
    id: 's4',
    parentId: 's3',
    name: 'prompt.template-render',
    service: 'orchestrator',
    kind: 'custom',
    status: 'ok',
    startMs: 385,
    durationMs: 24
  },
  {
    id: 's5',
    parentId: 'root',
    name: 'router.priority-eval',
    service: 'orchestrator',
    kind: 'custom',
    status: 'ok',
    startMs: 1072,
    durationMs: 18,
    output: { matchedBranch: 'IF (Escalate)' }
  },
  {
    id: 's6',
    parentId: 'root',
    name: 'webhook.pager-attempt-1',
    service: 'incident-bridge',
    kind: 'tool',
    status: 'error',
    startMs: 1100,
    durationMs: 190,
    errorMessage: 'HTTP 503 Service Unavailable — upstream rate limit, retrying with backoff',
    events: [{ name: 'retry-scheduled', timestampMs: 1290, attributes: { delayMs: 60 } }]
  },
  {
    id: 's7',
    parentId: 'root',
    name: 'webhook.pager-attempt-2',
    service: 'incident-bridge',
    kind: 'tool',
    status: 'ok',
    startMs: 1350,
    durationMs: 218,
    input: { endpoint: 'POST /v1/incidents/page', tier: 'enterprise' },
    output: { status: 202, ticketId: 'INC-4829' }
  },
  {
    id: 's8',
    parentId: 'root',
    name: 'llm.final-synthesis',
    service: 'anthropic-gateway',
    kind: 'llm',
    status: 'ok',
    startMs: 1580,
    durationMs: 96,
    tokens: { input: 780, output: 420, total: 1200 },
    costUsd: 0.0051
  }
]

export function TraceViewerDemo(): ReactNode {
  const [liveRunning, setLiveRunning] = useState(false)

  const spans = useMemo<readonly TraceSpan[]>(() => {
    if (!liveRunning) return BASE_SPANS
    return [
      ...BASE_SPANS,
      {
        id: 's9',
        parentId: 'root',
        name: 'audit.stream-archive',
        service: 'telemetry-sink',
        kind: 'tool',
        status: 'running',
        startMs: 1620,
        durationMs: 140,
        attributes: { streaming: true }
      }
    ]
  }, [liveRunning])

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <TraceViewer
        spans={spans}
        defaultSelectedSpanId="s3"
        showCriticalPath
        renderPayload={(payload) => (
          <JsonViewer value={payload} defaultExpandDepth={2} className="border-0" />
        )}
        className="h-full border-0 rounded-none"
      />

      <button
        type="button"
        aria-pressed={liveRunning}
        onClick={() => setLiveRunning((prev) => !prev)}
        className={`absolute start-3.5 bottom-3.5 z-10 inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium shadow-kumi-sm backdrop-blur-md transition-colors ${SOFT_FOCUS} ${
          liveRunning
            ? 'border-kumi-ring/60 bg-kumi-surface text-kumi-fg'
            : 'border-kumi-border/70 bg-kumi-surface/90 text-kumi-fg-muted hover:text-kumi-fg'
        }`}
      >
        <Activity
          size={12}
          className={liveRunning ? 'animate-pulse text-kumi-ring' : ''}
          aria-hidden="true"
        />
        <span>{liveRunning ? 'Live Span Active' : 'Simulate Live Span'}</span>
      </button>
    </div>
  )
}
