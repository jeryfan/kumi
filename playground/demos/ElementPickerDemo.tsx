// Interactive showcase for @jeryfan/kumi/element-picker (playground-only).
import {
  ElementPicker,
  type ElementPickItem,
  type ElementPickerMode
} from '@jeryfan/kumi/element-picker'
import { Check, Copy, Crosshair, Layers, MessageSquarePlus, Sparkles, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

export function ElementPickerDemo(): ReactNode {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [active, setActive] = useState(false)
  const [mode, setMode] = useState<ElementPickerMode>('multiple')
  const [annotatable, setAnnotatable] = useState(true)
  const [selected, setSelected] = useState<readonly ElementPickItem[]>([])
  const [copied, setCopied] = useState(false)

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
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ElementPicker
          active={active}
          onActiveChange={setActive}
          mode={mode}
          annotatable={annotatable}
          selected={selected}
          onSelectedChange={setSelected}
          containerRef={stageRef}
          shortcut="Alt+P"
        />

        <button
          type="button"
          onClick={() => setMode((m) => (m === 'multiple' ? 'single' : 'multiple'))}
          className={mode === 'multiple' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Layers size={12} aria-hidden="true" />
          <span>Mode: {mode}</span>
        </button>

        <button
          type="button"
          onClick={() => setAnnotatable((v) => !v)}
          className={annotatable ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <MessageSquarePlus size={12} aria-hidden="true" />
          <span>Inline Note: {annotatable ? 'ON' : 'OFF'}</span>
        </button>

        {selected.length > 0 ? (
          <button type="button" onClick={() => setSelected([])} className={CTRL_BTN}>
            <Trash2 size={12} aria-hidden="true" />
            <span>Clear ({selected.length})</span>
          </button>
        ) : null}

        <span className="ms-auto text-[11.5px] text-kumi-fg-muted">
          Click <strong className="font-medium text-kumi-fg">Pick element</strong> or press{' '}
          <kbd className="rounded border border-kumi-border bg-kumi-surface px-1 py-0.5 font-mono text-[10px]">
            Alt+P
          </kbd>{' '}
          · use{' '}
          <kbd className="rounded border border-kumi-border bg-kumi-surface px-1 py-0.5 font-mono text-[10px]">
            ↑/↓
          </kbd>{' '}
          to walk DOM parent/child
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        {/* Scoped Target Preview Canvas */}
        <div
          ref={stageRef}
          data-component="BillingCheckoutSurface"
          className="relative flex min-h-0 flex-col gap-4 overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-5"
        >
          <header
            data-component="WorkspaceHeader"
            className="flex items-center justify-between border-b border-kumi-border pb-3.5"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md bg-kumi-accent text-xs font-bold text-kumi-accent-fg">
                A
              </span>
              <div>
                <h2 className="text-sm font-semibold text-kumi-fg">Acme Cloud Console</h2>
                <p className="text-[11.5px] text-kumi-fg-muted">Production cluster · us-west-2</p>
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
                <span>Deploy Release</span>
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
                <div className="mt-1 font-mono text-[11px] text-kumi-fg-muted">{card.delta}</div>
              </article>
            ))}
          </section>

          <section
            data-component="UpgradeBannerCard"
            className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-4"
          >
            <div className="space-y-0.5">
              <h3 className="text-xs font-semibold text-kumi-fg">
                Edge Caching Policy · Preview Rule
              </h3>
              <p className="text-xs text-kumi-fg-muted">
                Hover and click any element inside this surface to capture its CSS selector, layout
                box, and optional instruction note.
              </p>
            </div>
            <button
              type="button"
              data-component="ReviewPolicyButton"
              className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border-strong bg-kumi-surface px-3 text-xs font-medium text-kumi-fg"
            >
              Review Policy
            </button>
          </section>
        </div>

        {/* Extracted AI Context Panel */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
          <div className="flex items-center justify-between border-b border-kumi-border px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-kumi-fg">
              <Crosshair size={13} className="text-kumi-ring" aria-hidden="true" />
              <span>Captured UI Context</span>
              <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                {selected.length}
              </span>
            </div>
            {selected.length > 0 ? (
              <button type="button" onClick={handleCopyContext} className={CTRL_BTN}>
                {copied ? <Check size={11} className="text-kumi-success" /> : <Copy size={11} />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
            {selected.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-kumi-fg-muted">
                <Crosshair size={20} className="opacity-45" aria-hidden="true" />
                <p>No elements captured yet.</p>
                <p className="text-[11px]">
                  Activate <strong className="font-medium text-kumi-fg">Pick element</strong> and
                  click any widget on the left to extract its structured snapshot.
                </p>
              </div>
            ) : (
              selected.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg/60 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-kumi-ring">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-kumi-accent text-[10px] text-kumi-accent-fg">
                        {idx + 1}
                      </span>
                      <span>{item.componentHint ?? `<${item.tagName}>`}</span>
                    </span>
                    <span className="font-mono text-[10px] text-kumi-fg-muted">
                      {Math.round(item.rect.width)}×{Math.round(item.rect.height)}
                    </span>
                  </div>

                  <code className="block truncate rounded bg-kumi-surface px-1.5 py-1 font-mono text-[10.5px] text-kumi-fg">
                    {item.selector}
                  </code>

                  {item.note ? (
                    <div className="rounded border border-kumi-ring/30 bg-kumi-surface px-2 py-1 text-[11px] text-kumi-fg">
                      “{item.note}”
                    </div>
                  ) : null}

                  {item.textPreview ? (
                    <p className="line-clamp-2 text-[11px] text-kumi-fg-muted">
                      {item.textPreview}
                    </p>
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
