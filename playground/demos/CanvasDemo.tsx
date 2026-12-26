// Interactive multimodal spatial board showcase composing a host AI context action via renderSelectionActions (playground-only).
import {
  Canvas,
  type CanvasEdge,
  type CanvasItem,
  type CanvasSelectionActionsContext,
  type CanvasViewport
} from '@jeryfan/kumi/canvas'
import { Check, Copy, RotateCcw, Sparkles, X } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

interface DemoAiContextPayload {
  readonly items: readonly CanvasItem[]
  readonly edges: readonly CanvasEdge[]
  readonly markdownContext: string
}

function getItemsInsideFrame(
  frame: CanvasItem,
  items: readonly CanvasItem[]
): readonly CanvasItem[] {
  return items.filter((item) => {
    if (item.id === frame.id || item.kind === 'frame') return false
    const cx = item.x + item.width / 2
    const cy = item.y + item.height / 2
    return (
      cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height
    )
  })
}

function formatDemoItemHeading(item: CanvasItem): string {
  const title = item.title?.trim()
  if (title) return title
  return `${item.kind.charAt(0).toUpperCase()}${item.kind.slice(1)} (${item.id})`
}

function buildDemoAiContext(ctx: CanvasSelectionActionsContext): DemoAiContextPayload {
  const includedIds = new Set<string>()
  for (const item of ctx.selectedItems) {
    includedIds.add(item.id)
    if (item.kind === 'frame') {
      for (const child of getItemsInsideFrame(item, ctx.items)) {
        includedIds.add(child.id)
      }
    }
  }
  const includedItems = ctx.items.filter((item) => includedIds.has(item.id))
  const itemById = new Map(includedItems.map((item) => [item.id, item] as const))
  const relevantEdges = ctx.edges.filter(
    (edge) => itemById.has(edge.source) && itemById.has(edge.target)
  )

  const lines: string[] = [
    '# Spatial Board Context',
    '',
    `> ${includedItems.length} ${includedItems.length === 1 ? 'item' : 'items'}, ${relevantEdges.length} ${relevantEdges.length === 1 ? 'connection' : 'connections'}`
  ]

  const appendCard = (item: CanvasItem): void => {
    const kindTag = item.kind.charAt(0).toUpperCase() + item.kind.slice(1)
    const colorMeta = item.color && item.kind === 'sticky' ? ` · ${item.color}` : ''
    lines.push('', `### [${kindTag}${colorMeta}] ${formatDemoItemHeading(item)}`)
    if (item.tags && item.tags.length > 0) {
      lines.push(`Tags: ${item.tags.map((tag) => `#${tag}`).join(', ')}`)
    }
    if (item.kind === 'link' && item.href) {
      lines.push(item.domain ? `URL: ${item.href} (${item.domain})` : `URL: ${item.href}`)
    }
    if (item.kind === 'image' && item.imageAlt?.trim()) {
      lines.push(`Alt: ${item.imageAlt.trim()}`)
    }
    if (item.content?.trim()) {
      lines.push('', item.content.trim())
    }
  }

  const assignedIds = new Set<string>()
  const frames = includedItems.filter((item) => item.kind === 'frame')
  for (const frame of frames) {
    assignedIds.add(frame.id)
    lines.push('', `## Frame: ${formatDemoItemHeading(frame)}`)
    for (const child of getItemsInsideFrame(frame, includedItems)) {
      assignedIds.add(child.id)
      appendCard(child)
    }
  }

  const standaloneItems = includedItems.filter((item) => !assignedIds.has(item.id))
  if (standaloneItems.length > 0) {
    if (frames.length > 0) lines.push('', '## Standalone Items')
    for (const item of standaloneItems) appendCard(item)
  }

  if (relevantEdges.length > 0) {
    lines.push('', '## Connections')
    for (const edge of relevantEdges) {
      const source = itemById.get(edge.source)
      const target = itemById.get(edge.target)
      const suffix = edge.label?.trim() ? ` (${edge.label.trim()})` : ''
      lines.push(
        `- **${source ? formatDemoItemHeading(source) : edge.source}** -> **${target ? formatDemoItemHeading(target) : edge.target}**${suffix}`
      )
    }
  }

  return {
    items: includedItems,
    edges: relevantEdges,
    markdownContext: lines.join('\n').trim()
  }
}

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
      'Let teams cluster stickies, notes, images, and links in frames — then compose custom selection actions.',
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
      '## Spatial Context Spec\n- [x] Frame-aware drag & grouping\n- [x] Magnetic 6px guide snapping\n- [ ] Host `renderSelectionActions` slot\n\nPreserve **edge semantics** when serializing selected clusters for host workflows.',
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
      'Select the whole frame or lasso 2+ cards and click "Send to AI" in the selection bar to inspect the host-composed Markdown payload.',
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
  const [aiPayload, setAiPayload] = useState<DemoAiContextPayload | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleSendToAi = useCallback((ctx: CanvasSelectionActionsContext) => {
    setAiPayload(buildDemoAiContext(ctx))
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
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-kumi-bg">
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
          renderSelectionActions={(ctx) => (
            <button
              type="button"
              onClick={() => handleSendToAi(ctx)}
              className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-kumi-accent px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-kumi-accent-fg transition-opacity hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Send to AI</span>
            </button>
          )}
          className="h-full min-h-0 flex-1 border-0 rounded-none"
          toolbarEnd={
            <div className="inline-flex items-center gap-1 rounded-xl border border-kumi-border/65 bg-kumi-surface/90 p-1 shadow-kumi-sm backdrop-blur-md">
              <button
                type="button"
                onClick={handleReset}
                title="Reset board"
                aria-label="Reset board"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25"
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen((prev) => !prev)}
                aria-pressed={drawerOpen}
                className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25 ${
                  drawerOpen
                    ? 'bg-kumi-accent text-kumi-accent-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Sparkles size={12.5} aria-hidden="true" />
                <span>AI Context</span>
                {aiPayload ? (
                  <span className="rounded-full bg-current/15 px-1.5 py-0.25 text-[10px] font-semibold tabular-nums">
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
            className="flex h-full w-[348px] max-w-[44%] shrink-0 flex-col border-s border-kumi-border/75 bg-kumi-surface"
          >
            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-kumi-border/65 px-3.5">
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles size={13.5} className="shrink-0 text-kumi-ring" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-semibold text-kumi-fg">
                    AI Context Payload
                  </div>
                  <div className="truncate text-[10.5px] text-kumi-fg-muted">
                    {aiPayload
                      ? `${aiPayload.items.length} cards · ${aiPayload.edges.length} links · ~${approxTokens} tokens`
                      : 'Select cards and send to AI'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close AI context drawer"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25"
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
                      className="inline-flex items-center gap-1 rounded-md border border-kumi-border/65 bg-kumi-surface-subtle/80 px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg"
                    >
                      <span className="text-[9px] text-kumi-fg-muted uppercase">{item.kind}</span>
                      <span>{item.title || item.id}</span>
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    Markdown Context
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    {copied ? (
                      <>
                        <Check size={11.5} className="text-kumi-success" aria-hidden="true" />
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

                <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-kumi-border/65 bg-kumi-bg/70 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-kumi-fg">
                  {aiPayload.markdownContext}
                </pre>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                <Sparkles size={18} className="text-kumi-fg-muted/70" aria-hidden="true" />
                <p className="text-[12px] font-medium text-kumi-fg">No context captured yet</p>
                <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">
                  Select cards or a frame, then click <strong>Send to AI</strong> in the selection
                  bar.
                </p>
              </div>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
