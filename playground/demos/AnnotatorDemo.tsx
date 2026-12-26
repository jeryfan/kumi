// Interactive 3-surface showcase for @jeryfan/kumi/annotator (playground-only).
import {
  Annotator,
  type AnnotatorInteraction,
  type AnnotatorItem,
  type AnnotatorPoint,
  type AnnotatorRegion
} from '@jeryfan/kumi/annotator'
import {
  Check,
  Copy,
  Crosshair,
  FileText,
  Image as ImageIcon,
  LayoutTemplate,
  MapPin,
  Scan,
  Sparkles,
  SquareDashedMousePointer,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'

type SurfaceTab = 'ui' | 'image' | 'pdf'

interface PdfBlockSpec {
  readonly id: string
  readonly label: string
  readonly tagName: string
  readonly selector: string
  readonly preview: string
}

const IMAGE_MOCKUP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 740" width="1200" height="740">
  <rect width="1200" height="740" fill="#f4f3ef"/>
  <rect x="40" y="36" width="1120" height="668" rx="18" fill="#ffffff" stroke="#e2dfd7" stroke-width="2"/>
  <path d="M58 36H264V704H58C48.059 704 40 695.941 40 686V54C40 44.059 48.059 36 58 36Z" fill="#faf9f6"/>
  <line x1="264" y1="36" x2="264" y2="704" stroke="#ebe8e0" stroke-width="2"/>
  <text x="68" y="86" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="600">Kumi Studio</text>
  <rect x="56" y="102" width="192" height="36" rx="8" fill="#edece7"/>
  <text x="74" y="125" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="600">Overview</text>
  <text x="74" y="171" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Workflows</text>
  <text x="74" y="217" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Deployments</text>
  <text x="74" y="263" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Telemetry</text>
  <text x="74" y="309" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Themes</text>
  <text x="302" y="88" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="22" font-weight="600">Release Readiness Overview</text>
  <text x="302" y="114" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="14">Build #482 · Main branch · All verification gates green</text>
  <rect x="962" y="62" width="162" height="42" rx="10" fill="#1f2937"/>
  <text x="996" y="88" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="600">Publish v0.2.0</text>
  <rect x="302" y="148" width="260" height="126" rx="14" fill="#faf9f6" stroke="#e5e2da" stroke-width="1.5"/>
  <text x="324" y="184" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="500">Pack Sandboxes</text>
  <text x="324" y="234" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="32" font-weight="700">7 / 7</text>
  <rect x="324" y="250" width="48" height="5" rx="2.5" fill="#059669"/>
  <rect x="584" y="148" width="260" height="126" rx="14" fill="#faf9f6" stroke="#e5e2da" stroke-width="1.5"/>
  <text x="606" y="184" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="500">Core Gzip Size</text>
  <text x="606" y="234" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="32" font-weight="700">478 B</text>
  <rect x="606" y="250" width="48" height="5" rx="2.5" fill="#2563eb"/>
  <rect x="866" y="148" width="258" height="126" rx="14" fill="#faf9f6" stroke="#e5e2da" stroke-width="1.5"/>
  <text x="888" y="184" fill="#71717a" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="500">Unit Tests</text>
  <text x="888" y="234" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="32" font-weight="700">940</text>
  <rect x="888" y="250" width="48" height="5" rx="2.5" fill="#7c3aed"/>
  <rect x="302" y="304" width="822" height="360" rx="14" fill="#ffffff" stroke="#e5e2da" stroke-width="1.5"/>
  <text x="330" y="344" fill="#18181b" font-family="system-ui,-apple-system,sans-serif" font-size="16" font-weight="600">Visual Review Queue</text>
  <rect x="326" y="366" width="774" height="50" rx="10" fill="#faf9f6"/>
  <text x="346" y="396" fill="#27272a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Unified Annotator Spatial Overlay</text>
  <text x="1024" y="396" fill="#059669" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600">Verified</text>
  <rect x="326" y="432" width="774" height="50" rx="10" fill="#ffffff"/>
  <text x="346" y="462" fill="#27272a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Codex Floating Command Capsule</text>
  <text x="1024" y="462" fill="#059669" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600">Verified</text>
  <rect x="326" y="498" width="774" height="50" rx="10" fill="#faf9f6"/>
  <text x="346" y="528" fill="#27272a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">Normalized [0..1] Region Projection</text>
  <text x="1014" y="528" fill="#d97706" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600">In Review</text>
  <rect x="326" y="564" width="774" height="50" rx="10" fill="#ffffff"/>
  <text x="346" y="594" fill="#27272a" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="500">PDF &amp; OCR Magnetic Hit Testing</text>
  <text x="1032" y="594" fill="#2563eb" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600">Ready</text>
</svg>`

const IMAGE_MOCKUP_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(IMAGE_MOCKUP_SVG)}`

const IMAGE_OCR_REGIONS: readonly AnnotatorRegion[] = [
  {
    id: 'ocr-header-title',
    label: 'OCR · Title Block',
    tagName: 'ocr-heading',
    selector: 'ocr://release-mockup#title',
    textPreview: 'Release Readiness Overview — Build #482 · Main branch',
    normalizedRect: { x: 0.246, y: 0.072, width: 0.395, height: 0.095 }
  },
  {
    id: 'ocr-publish-cta',
    label: 'OCR · Publish CTA',
    tagName: 'ocr-button',
    selector: 'ocr://release-mockup#publish-cta',
    textPreview: 'Publish v0.2.0',
    normalizedRect: { x: 0.798, y: 0.078, width: 0.142, height: 0.068 }
  },
  {
    id: 'ocr-kpi-sandboxes',
    label: 'OCR · KPI Card',
    tagName: 'ocr-card',
    selector: 'ocr://release-mockup#kpi-sandboxes',
    textPreview: 'Pack Sandboxes: 7 / 7',
    normalizedRect: { x: 0.251, y: 0.198, width: 0.218, height: 0.173 }
  },
  {
    id: 'ocr-review-queue',
    label: 'OCR · Review Queue',
    tagName: 'ocr-table',
    selector: 'ocr://release-mockup#review-queue',
    textPreview: 'Visual Review Queue (4 items)',
    normalizedRect: { x: 0.251, y: 0.409, width: 0.687, height: 0.49 }
  }
]

const PDF_BLOCKS: readonly PdfBlockSpec[] = [
  {
    id: 'pdf-p1-title',
    tagName: 'pdf-heading',
    label: 'Page 1 · Title',
    selector: 'pdf://q4-brief.pdf#page=1&block=title',
    preview: 'Q4 Edge Runtime Architecture Brief'
  },
  {
    id: 'pdf-p1-summary',
    tagName: 'pdf-paragraph',
    label: 'Page 1 · Summary',
    selector: 'pdf://q4-brief.pdf#page=1&block=summary',
    preview:
      'Regional cold-start latency dropped 31% after migrating isolate snapshots to memory-mapped NVMe pools.'
  },
  {
    id: 'pdf-p1-chart',
    tagName: 'pdf-figure',
    label: 'Page 1 · Latency Chart',
    selector: 'pdf://q4-brief.pdf#page=1&block=latency-chart',
    preview: 'Figure 1 — P95 cold-start latency across Q1–Q4 (62ms → 38ms)'
  },
  {
    id: 'pdf-p1-table',
    tagName: 'pdf-table',
    label: 'Page 1 · SLO Table',
    selector: 'pdf://q4-brief.pdf#page=1&block=slo-table',
    preview:
      'Region SLO comparison: us-west-2 (99.98%), eu-central-1 (99.96%), ap-northeast-1 (99.95%)'
  }
]

const UI_INTERACTIONS: readonly AnnotatorInteraction[] = ['element', 'region']
const IMAGE_INTERACTIONS: readonly AnnotatorInteraction[] = ['element', 'region', 'pin']
const PDF_INTERACTIONS: readonly AnnotatorInteraction[] = ['element', 'region']

const TAB_BASE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const ACTION_GHOST =
  'inline-flex h-6 items-center gap-1 rounded-kumi-sm px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

const NEVER_MATCH_DOM = () => false

export function AnnotatorDemo(): ReactNode {
  const uiStageRef = useRef<HTMLDivElement | null>(null)
  const imageFrameRef = useRef<HTMLDivElement | null>(null)
  const pdfPageRef = useRef<HTMLDivElement | null>(null)
  const pdfBlockRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const [tab, setTab] = useState<SurfaceTab>('ui')
  const [active, setActive] = useState(false)
  const [ocrRegionsEnabled, setOcrRegionsEnabled] = useState(true)
  const [imageZoom, setImageZoom] = useState<'fit' | 'wide'>('fit')
  const [itemsByTab, setItemsByTab] = useState<Record<SurfaceTab, readonly AnnotatorItem[]>>({
    ui: [],
    image: [],
    pdf: []
  })
  const [copied, setCopied] = useState(false)

  const items = itemsByTab[tab]

  const activeContainerRef =
    tab === 'ui' ? uiStageRef : tab === 'image' ? imageFrameRef : pdfPageRef

  const activeInteractions =
    tab === 'ui' ? UI_INTERACTIONS : tab === 'image' ? IMAGE_INTERACTIONS : PDF_INTERACTIONS

  const handleItemsChange = useCallback(
    (next: readonly AnnotatorItem[]) => {
      setItemsByTab((prev) => ({ ...prev, [tab]: next }))
    },
    [tab]
  )

  const handleRemoveItem = useCallback(
    (id: string) => {
      setItemsByTab((prev) => ({
        ...prev,
        [tab]: prev[tab].filter((item) => item.id !== id)
      }))
    },
    [tab]
  )

  const handlePdfHitTest = useCallback((point: AnnotatorPoint): AnnotatorItem | null => {
    for (const block of PDF_BLOCKS) {
      const node = pdfBlockRefs.current[block.id]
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
          kind: 'element',
          label: block.label,
          selector: block.selector,
          tagName: block.tagName,
          textPreview: block.preview,
          componentHint: block.label,
          rect: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height
          }
        }
      }
    }
    return null
  }, [])

  const serializedItems = useMemo(
    () =>
      items.map((item, idx) => ({
        index: idx + 1,
        kind: item.kind,
        label: item.label,
        ...(item.selector ? { selector: item.selector } : {}),
        ...(item.normalizedRect ? { normalizedRect: item.normalizedRect } : {}),
        rect: {
          left: Math.round(item.rect.left),
          top: Math.round(item.rect.top),
          width: Math.round(item.rect.width),
          height: Math.round(item.rect.height)
        },
        ...(item.capture
          ? {
              capture: {
                ...(item.capture.mimeType ? { mimeType: item.capture.mimeType } : {}),
                ...(item.capture.width ? { width: item.capture.width } : {}),
                ...(item.capture.height ? { height: item.capture.height } : {}),
                ...(item.capture.blob ? { bytes: item.capture.blob.size } : {}),
                ...(item.capture.text ? { text: item.capture.text } : {})
              }
            }
          : {}),
        ...(item.note ? { note: item.note } : {})
      })),
    [items]
  )

  const handleCopyJson = () => {
    void navigator.clipboard?.writeText(JSON.stringify(serializedItems, null, 2)).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Annotator target surface"
            className="inline-flex items-center gap-0.5 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ui'}
              onClick={() => setTab('ui')}
              className={`${TAB_BASE} ${
                tab === 'ui'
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
              aria-selected={tab === 'image'}
              onClick={() => setTab('image')}
              className={`${TAB_BASE} ${
                tab === 'image'
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <ImageIcon size={13} aria-hidden="true" />
              <span>Image</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pdf'}
              onClick={() => setTab('pdf')}
              className={`${TAB_BASE} ${
                tab === 'pdf'
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <FileText size={13} aria-hidden="true" />
              <span>PDF / File</span>
            </button>
          </div>

          {tab === 'image' ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={ocrRegionsEnabled}
                onClick={() => setOcrRegionsEnabled((v) => !v)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45 ${
                  ocrRegionsEnabled
                    ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Scan size={12} aria-hidden="true" />
                <span>OCR Regions</span>
              </button>
              <button
                type="button"
                onClick={() => setImageZoom((z) => (z === 'fit' ? 'wide' : 'fit'))}
                className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px] font-medium text-kumi-fg-muted transition-colors hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45"
              >
                {imageZoom === 'fit' ? '100%' : '125%'}
              </button>
            </div>
          ) : null}
        </div>

        <Annotator
          active={active}
          onActiveChange={setActive}
          items={items}
          onItemsChange={handleItemsChange}
          mode="multiple"
          interactions={activeInteractions}
          annotatable
          capture
          showCapturePreview
          containerRef={activeContainerRef}
          regions={tab === 'image' && ocrRegionsEnabled ? IMAGE_OCR_REGIONS : undefined}
          hitTest={tab === 'pdf' ? handlePdfHitTest : undefined}
          filter={tab === 'ui' ? undefined : NEVER_MATCH_DOM}
          shortcut="Alt+A"
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_308px]">
        {/* Scoped Target Surface */}
        <div className="relative flex min-h-0 flex-col overflow-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-5">
          {tab === 'ui' ? (
            <div ref={uiStageRef} data-component="AcmeCloudSurface" className="flex flex-col gap-4">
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
          ) : tab === 'image' ? (
            <div className="flex flex-1 items-center justify-center">
              <div
                ref={imageFrameRef}
                className={`relative overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-bg shadow-kumi-sm transition-[width] duration-150 ${
                  imageZoom === 'fit' ? 'w-full max-w-[760px]' : 'w-[950px] max-w-none'
                }`}
              >
                <img
                  src={IMAGE_MOCKUP_SRC}
                  alt="Kumi Studio release overview UI mockup"
                  draggable={false}
                  className="block h-auto w-full select-none"
                />
              </div>
            </div>
          ) : (
            <div
              ref={pdfPageRef}
              className="mx-auto flex w-full max-w-[540px] flex-col gap-4 rounded-kumi-md border border-kumi-border bg-kumi-bg/55 p-6 shadow-kumi-sm"
            >
              <div className="flex items-center justify-between font-mono text-[10.5px] text-kumi-fg-muted">
                <span>q4-brief.pdf</span>
                <span>Page 1 / 4</span>
              </div>

              <div
                ref={(el) => {
                  pdfBlockRefs.current['pdf-p1-title'] = el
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
                  pdfBlockRefs.current['pdf-p1-summary'] = el
                }}
                className="rounded-kumi-sm p-2 text-xs leading-relaxed text-kumi-fg-muted"
              >
                Regional cold-start latency dropped 31% after migrating isolate snapshots to
                memory-mapped NVMe pools. Tail latency remains stable under 2.4x peak burst load.
              </div>

              <div
                ref={(el) => {
                  pdfBlockRefs.current['pdf-p1-chart'] = el
                }}
                className="rounded-kumi-md border border-kumi-border bg-kumi-surface p-3.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-kumi-fg">P95 Cold-Start Latency</span>
                  <span className="font-mono text-[10.5px] text-kumi-fg-muted">ms · Q1–Q4</span>
                </div>
                <svg
                  viewBox="0 0 440 120"
                  role="img"
                  aria-label="P95 Cold-Start Latency Q1 to Q4 bar chart"
                  className="mt-2.5 block h-[112px] w-full"
                >
                  <rect width="440" height="120" rx="8" fill="#18181b" fillOpacity="0.06" />
                  {[
                    { x: 24, h: 66, label: 'Q1', val: '62 ms' },
                    { x: 130, h: 58, label: 'Q2', val: '54 ms' },
                    { x: 236, h: 48, label: 'Q3', val: '45 ms' },
                    { x: 342, h: 38, label: 'Q4', val: '38 ms' }
                  ].map((bar) => (
                    <g key={bar.label}>
                      <text
                        x={bar.x + 37}
                        y={92 - bar.h - 6}
                        textAnchor="middle"
                        fill="#71717a"
                        fontSize="11"
                        fontFamily="ui-monospace,SFMono-Regular,monospace"
                      >
                        {bar.val}
                      </text>
                      <rect
                        x={bar.x}
                        y={92 - bar.h}
                        width="74"
                        height={bar.h}
                        rx="6"
                        fill="#2563eb"
                        fillOpacity="0.82"
                      />
                      <text
                        x={bar.x + 37}
                        y="110"
                        textAnchor="middle"
                        fill="#71717a"
                        fontSize="11"
                        fontFamily="ui-monospace,SFMono-Regular,monospace"
                      >
                        {bar.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>

              <div
                ref={(el) => {
                  pdfBlockRefs.current['pdf-p1-table'] = el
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
                {items.length}
              </span>
            </div>
            {items.length > 0 ? (
              <div className="flex items-center gap-0.5">
                <button type="button" onClick={handleCopyJson} className={ACTION_GHOST}>
                  {copied ? (
                    <Check size={11} className="text-kumi-success" aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleItemsChange([])}
                  aria-label="Clear captured items"
                  className={ACTION_GHOST}
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
            {items.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-kumi-fg-muted">
                <Crosshair size={16} className="opacity-40" aria-hidden="true" />
                <span>No annotations yet</span>
              </div>
            ) : (
              items.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg/55 p-2.5 text-xs"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-kumi-fg font-mono text-[10px] font-semibold text-kumi-bg">
                      {idx + 1}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                      {item.kind === 'element' ? (
                        <Crosshair size={9.5} aria-hidden="true" />
                      ) : item.kind === 'region' ? (
                        <SquareDashedMousePointer size={9.5} aria-hidden="true" />
                      ) : (
                        <MapPin size={9.5} aria-hidden="true" />
                      )}
                      <span>
                        {item.kind === 'element'
                          ? 'Element'
                          : item.kind === 'region'
                            ? 'Region'
                            : 'Pin'}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-kumi-fg">
                      {item.componentHint ?? item.label ?? item.tagName ?? item.id}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove item ${idx + 1}`}
                      onClick={() => handleRemoveItem(item.id)}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>

                  {item.capture?.dataUrl ? (
                    <div className="overflow-hidden rounded-kumi-sm border border-kumi-border bg-kumi-surface p-1.5">
                      <img
                        src={item.capture.dataUrl}
                        alt={`Captured crop ${idx + 1}`}
                        className="mx-auto block max-h-24 w-auto max-w-full rounded-[4px] object-contain"
                      />
                      {item.capture.width && item.capture.height ? (
                        <div className="mt-1 flex items-center justify-between font-mono text-[9.5px] text-kumi-fg-muted">
                          <span>
                            {item.capture.width}×{item.capture.height}
                          </span>
                          <span>PNG</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <code className="block truncate rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                    {formatItemCoordinates(item)}
                  </code>

                  {item.capture?.text ? (
                    <p className="line-clamp-2 rounded-kumi-sm bg-kumi-surface/80 px-2 py-1 text-[10.5px] leading-snug text-kumi-fg-muted">
                      {item.capture.text}
                    </p>
                  ) : null}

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

function formatItemCoordinates(item: AnnotatorItem): string {
  if (item.kind === 'pin' && item.normalizedRect) {
    return `x=${item.normalizedRect.x.toFixed(3)}, y=${item.normalizedRect.y.toFixed(3)}`
  }
  if (item.kind === 'region' && item.normalizedRect) {
    const n = item.normalizedRect
    return `x=${n.x.toFixed(2)} y=${n.y.toFixed(2)} w=${n.width.toFixed(2)} h=${n.height.toFixed(2)}`
  }
  if (item.selector) {
    return item.selector
  }
  return `${Math.round(item.rect.width)}×${Math.round(item.rect.height)}`
}
