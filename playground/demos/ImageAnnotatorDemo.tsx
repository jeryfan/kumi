// Interactive showcase for @jeryfan/kumi/image-annotator (playground-only).
import { ImageAnnotator, type ImageAnnotation } from '@jeryfan/kumi/image-annotator'
import { Check, Lock, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

// 1x1 neutral raster PNG fallback when canvas 2D context is unavailable (e.g. non-canvas environment).
const FALLBACK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function generateUiMockupPng(): string {
  if (typeof document === 'undefined') return FALLBACK_PNG
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 740
  const ctx = canvas.getContext('2d')
  if (!ctx) return FALLBACK_PNG

  // Canvas backdrop
  ctx.fillStyle = '#f4f3ef'
  ctx.fillRect(0, 0, 1200, 740)

  // App window shell
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#e2dfd7'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(40, 36, 1120, 668, 18)
  ctx.fill()
  ctx.stroke()

  // Left sidebar
  ctx.fillStyle = '#faf9f6'
  ctx.beginPath()
  ctx.roundRect(40, 36, 224, 668, [18, 0, 0, 18])
  ctx.fill()
  ctx.strokeStyle = '#ebe8e0'
  ctx.beginPath()
  ctx.moveTo(264, 36)
  ctx.lineTo(264, 704)
  ctx.stroke()

  // Sidebar items
  ctx.fillStyle = '#18181b'
  ctx.font = '600 18px system-ui, -apple-system, sans-serif'
  ctx.fillText('Kumi Studio', 68, 86)

  const navItems = ['Overview', 'Workflows', 'Deployments', 'Telemetry', 'Themes']
  navItems.forEach((label, idx) => {
    const y = 126 + idx * 46
    if (idx === 0) {
      ctx.fillStyle = '#edece7'
      ctx.beginPath()
      ctx.roundRect(56, y - 24, 192, 36, 8)
      ctx.fill()
    }
    ctx.fillStyle = idx === 0 ? '#18181b' : '#71717a'
    ctx.font = `${idx === 0 ? '600' : '500'} 14px system-ui, -apple-system, sans-serif`
    ctx.fillText(label, 74, y)
  })

  // Top header inside app window
  ctx.fillStyle = '#18181b'
  ctx.font = '600 22px system-ui, -apple-system, sans-serif'
  ctx.fillText('Release Readiness Overview', 302, 88)

  ctx.fillStyle = '#71717a'
  ctx.font = '400 14px system-ui, -apple-system, sans-serif'
  ctx.fillText('Build #482 · Main branch · All verification gates green', 302, 114)

  // Primary CTA button in top-right
  ctx.fillStyle = '#1f2937'
  ctx.beginPath()
  ctx.roundRect(962, 62, 162, 42, 10)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '600 14px system-ui, -apple-system, sans-serif'
  ctx.fillText('Publish v0.2.0', 996, 88)

  // KPI cards row
  const kpis = [
    { title: 'Pack Sandboxes', value: '7 / 7', accent: '#059669' },
    { title: 'Gzip Core Size', value: '478 B', accent: '#2563eb' },
    { title: 'Unit Tests', value: '892', accent: '#7c3aed' }
  ]
  kpis.forEach((kpi, idx) => {
    const x = 302 + idx * 282
    ctx.fillStyle = '#faf9f6'
    ctx.strokeStyle = '#e5e2da'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(x, 148, 260, 126, 14)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#71717a'
    ctx.font = '500 13px system-ui, -apple-system, sans-serif'
    ctx.fillText(kpi.title, x + 22, 184)

    ctx.fillStyle = '#18181b'
    ctx.font = '700 32px system-ui, -apple-system, sans-serif'
    ctx.fillText(kpi.value, x + 22, 234)

    ctx.fillStyle = kpi.accent
    ctx.beginPath()
    ctx.roundRect(x + 22, 250, 48, 5, 3)
    ctx.fill()
  })

  // Main detail card
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#e5e2da'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(302, 304, 822, 360, 14)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#18181b'
  ctx.font = '600 16px system-ui, -apple-system, sans-serif'
  ctx.fillText('Visual Review Queue', 330, 344)

  const rows = [
    ['WorkflowCanvas Iteration Sub-Flow', 'Verified', '#059669'],
    ['MessageBubble Sculpted Elevation', 'Verified', '#059669'],
    ['Content 4-Edge Resize Hairline', 'In Review', '#d97706'],
    ['ImageAnnotator Normalized Vector Layer', 'Draft', '#2563eb']
  ] as const

  rows.forEach(([title, status, color], idx) => {
    const y = 382 + idx * 66
    ctx.fillStyle = idx % 2 === 0 ? '#faf9f6' : '#ffffff'
    ctx.beginPath()
    ctx.roundRect(326, y - 24, 774, 50, 10)
    ctx.fill()

    ctx.fillStyle = '#27272a'
    ctx.font = '500 14px system-ui, -apple-system, sans-serif'
    ctx.fillText(title, 346, y + 6)

    ctx.fillStyle = color
    ctx.font = '600 12px system-ui, -apple-system, sans-serif'
    ctx.fillText(status, 1018, y + 6)
  })

  return canvas.toDataURL('image/png')
}

const INITIAL_ANNOTATIONS: readonly ImageAnnotation[] = [
  {
    id: 'ann-rect-cta',
    type: 'rect',
    x: 0.794,
    y: 0.074,
    width: 0.148,
    height: 0.074,
    color: '#e11d48',
    strokeWidth: 3,
    comment: 'Increase CTA contrast slightly and add subtle keyboard shortcut hint.'
  },
  {
    id: 'ann-arrow-kpi',
    type: 'arrow',
    x1: 0.41,
    y1: 0.43,
    x2: 0.36,
    y2: 0.33,
    color: '#2563eb',
    strokeWidth: 3,
    comment: 'Align KPI progress bar baseline with card inner padding.'
  },
  {
    id: 'ann-pin-1',
    type: 'pin',
    x: 0.87,
    y: 0.695,
    index: 1,
    color: '#059669',
    comment: 'Status badge alignment looks crisp across light & dark themes.',
    author: 'Design Review'
  }
]

export function ImageAnnotatorDemo(): ReactNode {
  const [imageSrc, setImageSrc] = useState<string>(FALLBACK_PNG)
  const [annotations, setAnnotations] = useState<readonly ImageAnnotation[]>(INITIAL_ANNOTATIONS)
  const [readOnly, setReadOnly] = useState(false)
  const [exportedCount, setExportedCount] = useState<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setImageSrc(generateUiMockupPng())
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  const handleExport = (items: readonly ImageAnnotation[]) => {
    setExportedCount(items.length)
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(JSON.stringify(items, null, 2)).catch(() => {
        // Why: clipboard write may be denied in sandboxed preview environments.
      })
    }
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setExportedCount(null)
      toastTimerRef.current = null
    }, 2000)
  }

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <ImageAnnotator
        src={imageSrc}
        alt="Kumi Studio release overview UI mockup"
        annotations={annotations}
        onAnnotationsChange={setAnnotations}
        showSidebar
        readOnly={readOnly}
        onExport={handleExport}
        className="h-full border-0 rounded-none"
        toolbarEnd={
          <div className="inline-flex items-center gap-1 ps-1">
            <button
              type="button"
              aria-pressed={readOnly}
              onClick={() => setReadOnly((v) => !v)}
              title={readOnly ? 'Switch to edit mode' : 'Switch to read-only mode'}
              className={`inline-flex h-6.5 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${SOFT_FOCUS} ${
                readOnly
                  ? 'bg-kumi-surface-subtle text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <Lock size={11.5} aria-hidden="true" />
              <span>Read-only</span>
            </button>
            <button
              type="button"
              onClick={() => setAnnotations(INITIAL_ANNOTATIONS)}
              title="Reset sample annotations"
              aria-label="Reset sample annotations"
              className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`}
            >
              <RotateCcw size={12} aria-hidden="true" />
            </button>
          </div>
        }
      />

      {exportedCount !== null ? (
        <div
          role="status"
          className="pointer-events-none absolute bottom-4 start-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-kumi-border/75 bg-kumi-surface/95 px-3 py-1.5 text-[11.5px] font-medium text-kumi-fg shadow-kumi-md backdrop-blur-md"
        >
          <Check size={12} className="text-kumi-success" aria-hidden="true" />
          <span>Copied {exportedCount} normalized annotations</span>
        </div>
      ) : null}
    </div>
  )
}
