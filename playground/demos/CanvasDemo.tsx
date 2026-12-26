// Interactive multimodal AI Product Design & Research spatial board showcase for Canvas (playground-only).
import {
  Canvas,
  type CanvasAiContextPayload,
  type CanvasEdge,
  type CanvasItem,
  type CanvasViewport
} from '@jeryfan/kumi/canvas'
import { Check, Copy, RotateCcw, Sparkles, X } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

// Valid 48x32 raster PNG color-block moodboard study (offline-safe, passes strict raster URL validation).
const STUDIO_PALETTE_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAATklEQVR42mPQtvIiCXkXdpGEnm5OIgkxjDpo1EGjDhp10KiDRh006qBRB406aNRBQ8xBXz6+pgq6llNFFTTqoFEHjTpo1EGjDhp1EIkIANeWCNd2H0SoAAAAAElFTkSuQmCC'

const INITIAL_ITEMS: readonly CanvasItem[] = [
  {
    id: 'frame-discovery',
    kind: 'frame',
    x: 40,
    y: 48,
    width: 580,
    height: 410,
    title: 'Q2 Spatial AI Discovery',
    color: 'stone',
    zIndex: 0
  },
  {
    id: 'sticky-pain',
    kind: 'sticky',
    x: 72,
    y: 112,
    width: 224,
    height: 152,
    title: 'User Friction',
    content:
      'Linear chat threads lose spatial links between design mocks, research quotes, and architecture specs.',
    color: 'amber',
    zIndex: 1
  },
  {
    id: 'sticky-bet',
    kind: 'sticky',
    x: 72,
    y: 286,
    width: 224,
    height: 146,
    title: 'Product Bet',
    content:
      'Let teams cluster stickies, notes, images, and links in frames — then send curated clusters straight to AI.',
    color: 'sage',
    zIndex: 2
  },
  {
    id: 'note-brief',
    kind: 'note',
    x: 326,
    y: 112,
    width: 266,
    height: 320,
    title: 'Synthesis Brief',
    content:
      '## Spatial Context Spec\n- [x] Frame-aware drag & grouping\n- [x] Magnetic 6px guide snapping\n- [ ] Multi-card `markdownContext` eval\n\nPreserve **edge semantics** when serializing selected clusters for LLM synthesis.',
    tags: ['spatial-ai', 'ux-research', 'q2'],
    zIndex: 3
  },
  {
    id: 'img-moodboard',
    kind: 'image',
    x: 676,
    y: 56,
    width: 244,
    height: 196,
    title: 'Nordic Studio Palette',
    imageUrl: STUDIO_PALETTE_PNG,
    imageAlt: 'Five-tone Nordic slate, steel blue, amber, cream, and rose palette swatch',
    zIndex: 4
  },
  {
    id: 'link-rfc',
    kind: 'link',
    x: 676,
    y: 278,
    width: 244,
    height: 156,
    title: 'Multimodal Context Graph RFC',
    content:
      'Guidelines for grounding assistant prompts with structured board frames and directed card edges.',
    href: 'https://example.com/rfc/spatial-context',
    domain: 'example.com',
    tags: ['rfc', 'context'],
    zIndex: 5
  },
  {
    id: 'sticky-next',
    kind: 'sticky',
    x: 960,
    y: 150,
    width: 220,
    height: 160,
    title: 'Next Experiment',
    content:
      'Select the whole frame or lasso 2+ cards and click "Send to AI" to inspect the generated Markdown payload.',
    color: 'sky',
    zIndex: 6
  }
]

const INITIAL_EDGES: readonly CanvasEdge[] = [
  {
    id: 'e-pain-bet',
    source: 'sticky-pain',
    target: 'sticky-bet',
    label: 'motivates'
  },
  {
    id: 'e-bet-brief',
    source: 'sticky-bet',
    target: 'note-brief',
    label: 'defines'
  },
  {
    id: 'e-palette-brief',
    source: 'img-moodboard',
    target: 'note-brief',
    label: 'visual ref',
    dashed: true
  },
  {
    id: 'e-rfc-next',
    source: 'link-rfc',
    target: 'sticky-next',
    label: 'guides'
  }
]

const INITIAL_VIEWPORT: CanvasViewport = { x: 16, y: 12, zoom: 0.92 }

export function CanvasDemo(): ReactNode {
  const [items, setItems] = useState<readonly CanvasItem[]>(INITIAL_ITEMS)
  const [edges, setEdges] = useState<readonly CanvasEdge[]>(INITIAL_EDGES)
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(['frame-discovery'])
  const [viewport, setViewport] = useState<CanvasViewport>(INITIAL_VIEWPORT)
  const [aiPayload, setAiPayload] = useState<CanvasAiContextPayload | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleSendToAi = useCallback((payload: CanvasAiContextPayload) => {
    setAiPayload(payload)
    setDrawerOpen(true)
    setCopied(false)
  }, [])

  const handleReset = useCallback(() => {
    setItems(INITIAL_ITEMS)
    setEdges(INITIAL_EDGES)
    setSelectedIds(['frame-discovery'])
    setViewport(INITIAL_VIEWPORT)
    setAiPayload(null)
    setDrawerOpen(false)
  }, [])

  const handleCopyMarkdown = useCallback(() => {
    if (!aiPayload) return
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(aiPayload.markdownContext).catch(() => {
        // Why: clipboard write may be denied in insecure or sandboxed preview contexts.
      })
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }, [aiPayload])

  const approxTokens = useMemo(() => {
    if (!aiPayload) return 0
    return Math.max(1, Math.ceil(aiPayload.markdownContext.length / 4))
  }, [aiPayload])

  return (
    <div className="flex h-[680px] w-full flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
      <div className="relative flex min-h-0 flex-1">
        <Canvas
          items={items}
          onItemsChange={setItems}
          edges={edges}
          onEdgesChange={setEdges}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          viewport={viewport}
          onViewportChange={setViewport}
          onSendToAi={handleSendToAi}
          className="h-full min-h-0 flex-1"
          toolbarEnd={
            <div className="inline-flex items-center gap-1.5 rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface/90 p-1 shadow-sm backdrop-blur-md">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <RotateCcw size={12.5} aria-hidden="true" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen((prev) => !prev)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md px-2.5 text-[11.5px] font-medium transition-colors ${
                  drawerOpen
                    ? 'bg-kumi-accent text-kumi-accent-fg'
                    : 'bg-kumi-surface-subtle text-kumi-fg hover:bg-kumi-surface-hover'
                }`}
              >
                <Sparkles size={12.5} aria-hidden="true" />
                <span>AI Context</span>
                {aiPayload ? (
                  <span className="rounded-full bg-current/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {aiPayload.items.length}
                  </span>
                ) : null}
              </button>
            </div>
          }
        />

        {drawerOpen ? (
          <aside
            aria-label="AI Context Inspector"
            className="flex h-full w-[348px] max-w-[44%] shrink-0 flex-col border-s border-kumi-border bg-kumi-surface"
          >
            <div className="flex items-center justify-between gap-2 border-b border-kumi-border px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-md bg-kumi-surface-subtle text-kumi-ring">
                  <Sparkles size={13.5} aria-hidden="true" />
                </span>
                <div>
                  <div className="text-[12.5px] font-semibold text-kumi-fg">AI Context Payload</div>
                  <div className="text-[10.5px] text-kumi-fg-muted">
                    {aiPayload
                      ? `${aiPayload.items.length} cards · ${aiPayload.edges.length} links · ~${approxTokens} tokens`
                      : 'Ready for spatial selection'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close AI context drawer"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={13.5} aria-hidden="true" />
              </button>
            </div>

            {aiPayload ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {aiPayload.items.map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg"
                    >
                      <span className="uppercase text-[9px] text-kumi-fg-muted">{item.kind}</span>
                      <span>{item.title || item.id}</span>
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
                    Structured Markdown
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                  >
                    {copied ? (
                      <>
                        <Check size={11.5} aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={11.5} aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="min-h-0 flex-1 overflow-auto rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-kumi-fg">
                  {aiPayload.markdownContext}
                </pre>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                <Sparkles size={20} className="text-kumi-fg-muted" aria-hidden="true" />
                <p className="text-[12px] font-medium text-kumi-fg">No context captured yet</p>
                <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">
                  Select any cards or click the &ldquo;Q2 Spatial AI Discovery&rdquo; frame, then
                  click <strong>Send to AI</strong> in the floating selection bar.
                </p>
              </div>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
