// Interactive showcase for @jeryfan/kumi/element-picker (playground-only).
import {
  ElementPicker,
  type ElementComputedSummary,
  type ElementPickerPoint,
  type ElementPickItem
} from '@jeryfan/kumi/element-picker'
import { Check, Copy, Crosshair, FileText, LayoutTemplate, Sparkles, Trash2, X } from 'lucide-react'
import { useCallback, useRef, useState, type ReactNode } from 'react'

type StageTab = 'ui' | 'file'

interface VirtualFileBlockSpec {
  readonly id: string
  readonly tagName: string
  readonly kind: string
  readonly label: string
  readonly selector: string
  readonly preview: string
}

const EMPTY_COMPUTED_STYLES: ElementComputedSummary = {
  display: 'block',
  position: 'relative',
  color: '',
  backgroundColor: '',
  fontSize: '',
  fontFamily: '',
  padding: '',
  borderRadius: ''
}

const FILE_BLOCKS: readonly VirtualFileBlockSpec[] = [
  {
    id: 'pdf-p1-title',
    tagName: 'pdf-heading',
    kind: 'heading',
    label: 'Page 1 · Title',
    selector: 'pdf://q4-brief.pdf#page=1&block=title',
    preview: 'Q4 Edge Runtime Architecture Brief'
  },
  {
    id: 'pdf-p1-summary',
    tagName: 'pdf-paragraph',
    kind: 'summary',
    label: 'Page 1 · Summary',
    selector: 'pdf://q4-brief.pdf#page=1&block=summary',
    preview:
      'Regional cold-start latency dropped 31% after migrating isolate snapshots to memory-mapped NVMe pools.'
  },
  {
    id: 'pdf-p1-chart',
    tagName: 'pdf-figure',
    kind: 'chart',
    label: 'Page 1 · Latency Chart',
    selector: 'pdf://q4-brief.pdf#page=1&block=latency-chart',
    preview: 'Figure 1 — P95 cold-start latency across Q1–Q4 (62ms → 38ms)'
  },
  {
    id: 'pdf-p1-table',
    tagName: 'pdf-table',
    kind: 'table',
    label: 'Page 1 · SLO Table',
    selector: 'pdf://q4-brief.pdf#page=1&block=slo-table',
    preview:
      'Region SLO comparison: us-west-2 (99.98%), eu-central-1 (99.96%), ap-northeast-1 (99.95%)'
  }
]

const TAB_BASE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const ACTION_GHOST =
  'inline-flex h-6 items-center gap-1 rounded-kumi-sm px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

export function ElementPickerDemo(): ReactNode {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const fileBlockRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const [stageTab, setStageTab] = useState<StageTab>('ui')
  const [active, setActive] = useState(false)
  const [selectedByTab, setSelectedByTab] = useState<Record<StageTab, readonly ElementPickItem[]>>({
    ui: [],
    file: []
  })
  const [copied, setCopied] = useState(false)

  const selected = selectedByTab[stageTab]

  const handleSelectedChange = useCallback(
    (next: readonly ElementPickItem[]) => {
      setSelectedByTab((prev) => ({ ...prev, [stageTab]: next }))
    },
    [stageTab]
  )

  const handleRemoveItem = useCallback(
    (id: string) => {
      setSelectedByTab((prev) => ({
        ...prev,
        [stageTab]: prev[stageTab].filter((item) => item.id !== id)
      }))
    },
    [stageTab]
  )

  const handleFileHitTest = useCallback((point: ElementPickerPoint): ElementPickItem | null => {
    for (const block of FILE_BLOCKS) {
      const node = fileBlockRefs.current[block.id]
      if (!node) continue
      const rect = node.getBoundingClientRect()
      if (
        point.x >= rect.left &&
        point.x <= rect.right &&
        point.y >= rect.top &&
        point.y <= rect.bottom
      ) {
        return {
          id: block.id,
          selector: block.selector,
          domPath: ['q4-brief.pdf', 'page-1', block.tagName],
          tagName: block.tagName,
          classList: [block.kind],
          textPreview: block.preview,
          componentHint: block.label,
          rect: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height
          },
          computedStyles: EMPTY_COMPUTED_STYLES
        }
      }
    }
    return null
  }, [])

  const handleCopyContext = () => {
    const payload = selected.map((item, idx) => ({
      index: idx + 1,
      selector: item.selector,
      tagName: item.tagName,
      componentHint: item.componentHint,
      text: item.textPreview,
      rect: item.rect,
      note: item.note
    }))
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Picker target surface"
          className="inline-flex items-center gap-0.5 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={stageTab === 'ui'}
            onClick={() => setStageTab('ui')}
            className={`${TAB_BASE} ${
              stageTab === 'ui'
                ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            <LayoutTemplate size={13} aria-hidden="true" />
            <span>Web UI</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stageTab === 'file'}
            onClick={() => setStageTab('file')}
            className={`${TAB_BASE} ${
              stageTab === 'file'
                ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            <FileText size={13} aria-hidden="true" />
            <span>PDF / File Blocks</span>
          </button>
        </div>

        <ElementPicker
          active={active}
          onActiveChange={setActive}
          mode="multiple"
          annotatable
          selected={selected}
          onSelectedChange={handleSelectedChange}
          containerRef={stageRef}
          hitTest={stageTab === 'file' ? handleFileHitTest : undefined}
          shortcut="Alt+P"
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
        {/* Scoped Target Surface */}
        <div
          ref={stageRef}
          data-component={stageTab === 'ui' ? 'AcmeCloudSurface' : 'PdfDocumentSurface'}
          className="relative flex min-h-0 flex-col overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-5"
        >
          {stageTab === 'ui' ? (
            <div className="flex flex-col gap-4">
              <header
                data-component="WorkspaceHeader"
                className="flex flex-wrap items-center justify-between gap-3 border-b border-kumi-border pb-3.5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md bg-kumi-accent text-xs font-bold text-kumi-accent-fg">
                    A
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-kumi-fg">Acme Cloud</h2>
                    <p className="text-[11.5px] text-kumi-fg-muted">Production · us-west-2</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    data-component="StatusPill"
                    className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-kumi-success"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-kumi-success" />
                    Healthy · 99.98%
                  </span>
                  <button
                    type="button"
                    data-component="PrimaryDeployButton"
                    className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg"
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span>Deploy</span>
                  </button>
                </div>
              </header>

              <section
                data-component="QuotaMetricsGrid"
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
                {[
                  {
                    id: 'MetricCard-Latency',
                    label: 'P95 Latency',
                    value: '38 ms',
                    delta: '-12% vs 7d'
                  },
                  {
                    id: 'MetricCard-Throughput',
                    label: 'Requests / min',
                    value: '14,820',
                    delta: '+8.4% vs 7d'
                  },
                  {
                    id: 'MetricCard-Errors',
                    label: 'Error Budget',
                    value: '99.4%',
                    delta: 'Within SLO'
                  }
                ].map((card) => (
                  <article
                    key={card.id}
                    data-component={card.id}
                    className="rounded-kumi-md border border-kumi-border bg-kumi-bg/60 p-3.5"
                  >
                    <div className="text-[11px] font-medium text-kumi-fg-muted">{card.label}</div>
                    <div className="mt-1 text-xl font-semibold tracking-tight text-kumi-fg">
                      {card.value}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-kumi-fg-muted">
                      {card.delta}
                    </div>
                  </article>
                ))}
              </section>

              <section
                data-component="CachingPolicyRow"
                className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/50 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <h3 className="text-xs font-semibold text-kumi-fg">
                    Edge Caching · Stale-While-Revalidate
                  </h3>
                  <p className="font-mono text-[11px] text-kumi-fg-muted">
                    max-age=60, stale-while-revalidate=300 · 14 edge regions
                  </p>
                </div>
                <button
                  type="button"
                  data-component="ReviewPolicyButton"
                  className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border-strong bg-kumi-surface px-3 text-xs font-medium text-kumi-fg"
                >
                  Edit Rule
                </button>
              </section>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-[540px] flex-col gap-4 rounded-kumi-md border border-kumi-border bg-kumi-bg/55 p-6 shadow-kumi-sm">
              <div className="flex items-center justify-between font-mono text-[10.5px] text-kumi-fg-muted">
                <span>q4-brief.pdf</span>
                <span>Page 1 / 4</span>
              </div>

              <div
                ref={(el) => {
                  fileBlockRefs.current['pdf-p1-title'] = el
                }}
                className="rounded-kumi-sm p-2"
              >
                <div className="text-[10px] font-medium uppercase tracking-wider text-kumi-fg-muted">
                  Architecture Brief
                </div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-kumi-fg">
                  Q4 Edge Runtime Architecture Brief
                </h2>
              </div>

              <div
                ref={(el) => {
                  fileBlockRefs.current['pdf-p1-summary'] = el
                }}
                className="rounded-kumi-sm p-2 text-xs leading-relaxed text-kumi-fg-muted"
              >
                Regional cold-start latency dropped 31% after migrating isolate snapshots to
                memory-mapped NVMe pools. Tail latency remains stable under 2.4x peak burst load.
              </div>

              <div
                ref={(el) => {
                  fileBlockRefs.current['pdf-p1-chart'] = el
                }}
                className="rounded-kumi-md border border-kumi-border bg-kumi-surface p-3.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-kumi-fg">P95 Cold-Start Latency</span>
                  <span className="font-mono text-[10.5px] text-kumi-fg-muted">ms · Q1–Q4</span>
                </div>
                <div className="mt-3 grid grid-cols-4 items-end gap-3 px-2 pt-2">
                  {[
                    { label: 'Q1', val: '62 ms', h: 'h-16' },
                    { label: 'Q2', val: '54 ms', h: 'h-14' },
                    { label: 'Q3', val: '45 ms', h: 'h-11' },
                    { label: 'Q4', val: '38 ms', h: 'h-9' }
                  ].map((bar) => (
                    <div key={bar.label} className="flex flex-col items-center gap-1.5">
                      <span className="font-mono text-[10px] text-kumi-fg-muted">{bar.val}</span>
                      <div
                        className={`w-full rounded-t-kumi-sm bg-kumi-ring/70 ${bar.h}`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[10px] text-kumi-fg-muted">{bar.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                ref={(el) => {
                  fileBlockRefs.current['pdf-p1-table'] = el
                }}
                className="overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface text-[11.5px]"
              >
                <div className="grid grid-cols-3 border-b border-kumi-border bg-kumi-surface-subtle/70 px-3 py-1.5 font-medium text-kumi-fg-muted">
                  <span>Region</span>
                  <span>Availability</span>
                  <span className="text-end">P95</span>
                </div>
                {[
                  { region: 'us-west-2', slo: '99.98%', p95: '36 ms' },
                  { region: 'eu-central-1', slo: '99.96%', p95: '41 ms' },
                  { region: 'ap-northeast-1', slo: '99.95%', p95: '39 ms' }
                ].map((row) => (
                  <div
                    key={row.region}
                    className="grid grid-cols-3 border-b border-kumi-border/60 px-3 py-1.5 font-mono text-[11px] text-kumi-fg last:border-b-0"
                  >
                    <span>{row.region}</span>
                    <span>{row.slo}</span>
                    <span className="text-end text-kumi-fg-muted">{row.p95}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Compact Captured Items Panel */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
          <div className="flex items-center justify-between border-b border-kumi-border px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-kumi-fg">
              <span>Captured</span>
              <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-kumi-fg-muted">
                {selected.length}
              </span>
            </div>
            {selected.length > 0 ? (
              <div className="flex items-center gap-0.5">
                <button type="button" onClick={handleCopyContext} className={ACTION_GHOST}>
                  {copied ? (
                    <Check size={11} className="text-kumi-success" aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectedChange([])}
                  aria-label="Clear captured items"
                  className={ACTION_GHOST}
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
            {selected.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-kumi-fg-muted">
                <Crosshair size={16} className="opacity-40" aria-hidden="true" />
                <span>No items captured</span>
              </div>
            ) : (
              selected.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg/55 p-2.5 text-xs"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-kumi-fg font-mono text-[10px] font-semibold text-kumi-bg">
                      {idx + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-kumi-fg">
                      {item.componentHint ?? `<${item.tagName}>`}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-kumi-fg-muted">
                      {Math.round(item.rect.width)}×{Math.round(item.rect.height)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${item.componentHint ?? item.tagName}`}
                      onClick={() => handleRemoveItem(item.id)}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>

                  <code className="block truncate rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                    {item.selector}
                  </code>

                  {item.note ? (
                    <div className="rounded-kumi-sm bg-kumi-surface px-2 py-1 text-[11px] text-kumi-fg">
                      “{item.note}”
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
