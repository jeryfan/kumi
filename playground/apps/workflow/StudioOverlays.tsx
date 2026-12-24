// Top-bar Online Collaborators presence popover, Version History snapshot drawer, and JSON DSL import/export modal for Workflow Studio.
import type { CanvasCollaborator, CanvasPoint } from '@jeryfan/kumi/canvas'
import {
  Check,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  History,
  RotateCcw,
  Tag,
  Trash2,
  Upload,
  Users,
  X
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { WorkflowVersionSnapshot } from './types.js'

export function useDismissibleLayer(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void
): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      const container = ref.current
      if (!container) return
      if (event.target instanceof Node && !container.contains(event.target)) {
        onCloseRef.current()
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current()
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [ref, open])
}

export function OnlineUsersBar({
  collaborators,
  lastSyncedAt,
  onJumpToPeer,
  onOpenSecondTab
}: {
  readonly collaborators: readonly CanvasCollaborator[]
  readonly lastSyncedAt: number | null
  readonly onJumpToPeer: (peer: CanvasCollaborator) => void
  readonly onOpenSecondTab: () => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const remoteCount = collaborators.filter((c) => !c.isSelf).length

  useDismissibleLayer(containerRef, open, () => setOpen(false))

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        title="Online collaborators & real-time multi-tab sync"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
      >
        <span className="flex -space-x-1.5">
          {collaborators.slice(0, 3).map((peer) => (
            <span
              key={peer.id}
              className="flex h-4.5 w-4.5 items-center justify-center rounded-full border border-kumi-surface text-[9px] font-bold text-white"
              style={{ backgroundColor: peer.color }}
            >
              {peer.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </span>
        <span className="hidden font-mono text-[10.5px] text-kumi-fg-muted xl:inline">
          {remoteCount > 0 ? `${collaborators.length} synced` : 'Sync live'}
        </span>
      </button>

      {open ? (
        <div className="absolute end-0 top-full z-50 mt-1.5 w-68 rounded-xl border border-kumi-border bg-kumi-surface p-2.5 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-kumi-fg">
              <Users size={13} />
              <span>Collaborators ({collaborators.length})</span>
            </div>
            <button
              type="button"
              aria-label="Close collaborators popover"
              onClick={() => setOpen(false)}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover"
            >
              <X size={12} />
            </button>
          </div>

          <div className="space-y-1">
            {collaborators.map((peer) => {
              const canJump = !peer.isSelf && Boolean(peer.cursor || peer.editingNodeId)
              return (
                <div
                  key={peer.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-kumi-surface-subtle px-2 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: peer.color }}
                    >
                      {peer.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[11.5px] font-medium text-kumi-fg">
                        {peer.name}
                        {peer.isSelf ? (
                          <span className="ms-1 text-[10px] text-kumi-fg-muted">(You)</span>
                        ) : null}
                      </div>
                      {peer.editingNodeId ? (
                        <div className="truncate font-mono text-[10px] text-kumi-fg-muted">
                          Editing {peer.editingNodeId}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {canJump ? (
                    <button
                      type="button"
                      title="Jump to collaborator"
                      onClick={() => {
                        onJumpToPeer(peer)
                        setOpen(false)
                      }}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-ring"
                    >
                      <Crosshair size={12} />
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>

          <div className="mt-2.5 border-t border-kumi-border pt-2">
            <button
              type="button"
              onClick={() => {
                onOpenSecondTab()
                setOpen(false)
              }}
              className="flex h-7.5 w-full items-center justify-center gap-1.5 rounded-lg border border-kumi-border bg-kumi-surface-subtle text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
            >
              <ExternalLink size={12} />
              <span>Open 2nd Tab to Test Live Sync</span>
            </button>
            <p className="mt-1.5 mb-0 text-[10px] leading-snug text-kumi-fg-muted">
              Changes, cursors, and variables sync automatically across same-origin tabs via
              BroadcastChannel.
              {lastSyncedAt ? ` Last sync ${new Date(lastSyncedAt).toLocaleTimeString()}.` : ''}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function VersionHistoryDrawer({
  versions,
  onPublish,
  onRestore,
  onDelete,
  onClose
}: {
  readonly versions: readonly WorkflowVersionSnapshot[]
  readonly onPublish: (label: string, notes: string) => void
  readonly onRestore: (snapshot: WorkflowVersionSnapshot) => void
  readonly onDelete: (id: string) => void
  readonly onClose: () => void
}): ReactNode {
  const [label, setLabel] = useState(`v1.${versions.length}`)
  const [notes, setNotes] = useState('')

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      <div className="flex items-center justify-between border-b border-kumi-border px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <History size={14} />
          <span className="text-[13px] font-semibold">Version History</span>
        </div>
        <button
          type="button"
          aria-label="Close version history"
          onClick={onClose}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
        >
          <X size={13.5} />
        </button>
      </div>

      {/* Publish New Snapshot Form */}
      <div className="space-y-2 border-b border-kumi-border bg-kumi-surface-subtle/60 p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
          Publish Snapshot
        </div>
        <input
          type="text"
          value={label}
          placeholder="Version tag (e.g. v1.2)"
          onChange={(e) => setLabel(e.target.value)}
          className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring"
        />
        <input
          type="text"
          value={notes}
          placeholder="Release notes (optional)…"
          onChange={(e) => setNotes(e.target.value)}
          className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring"
        />
        <button
          type="button"
          onClick={() => {
            const clean = label.trim() || `v1.${versions.length}`
            onPublish(clean, notes.trim())
            setLabel(`v1.${versions.length + 1}`)
            setNotes('')
          }}
          className="flex h-7.5 w-full items-center justify-center gap-1.5 rounded-md bg-kumi-accent text-[11.5px] font-semibold text-kumi-accent-fg hover:opacity-90"
        >
          <Tag size={11.5} />
          <span>Save Published Version</span>
        </button>
      </div>

      {/* Snapshot List */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        <div className="rounded-lg border border-kumi-ring/40 bg-kumi-ring/8 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-kumi-fg">Current Draft</span>
            <span className="rounded-full bg-kumi-ring/20 px-2 py-0.5 text-[10px] font-semibold text-kumi-ring">
              Active
            </span>
          </div>
          <p className="mt-1 mb-0 text-[11px] text-kumi-fg-muted">
            Live working graph with auto-synced collaboration state.
          </p>
        </div>

        {versions.map((ver) => (
          <div
            key={ver.id}
            className="space-y-1.5 rounded-lg border border-kumi-border bg-kumi-surface-subtle p-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[12px] font-semibold text-kumi-fg">{ver.label}</span>
              <span className="font-mono text-[10px] text-kumi-fg-muted">{ver.createdAt}</span>
            </div>
            {ver.notes ? <p className="m-0 text-[11px] text-kumi-fg-muted">{ver.notes}</p> : null}
            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[10px] text-kumi-fg-muted">
                {ver.graph.nodes.length} nodes · {ver.graph.edges.length} edges
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRestore(ver)}
                  className="inline-flex h-6 items-center gap-1 rounded border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg hover:border-kumi-ring"
                >
                  <RotateCcw size={10.5} />
                  <span>Restore</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${ver.label}`}
                  onClick={() => onDelete(ver.id)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function DslDialog({
  dslJson,
  onImportJson,
  onClose
}: {
  readonly dslJson: string
  readonly onImportJson: (raw: string) => string | null
  readonly onClose: () => void
}): ReactNode {
  const [tab, setTab] = useState<'export' | 'import'>('export')
  const [importDraft, setImportDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleDownload = () => {
    const blob = new Blob([dslJson], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'kumi-workflow-dsl.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workflow DSL Export and Import"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-kumi-border bg-kumi-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-kumi-border px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`rounded-md px-2.5 py-1 text-[12px] font-semibold ${
                tab === 'export'
                  ? 'bg-kumi-accent text-kumi-accent-fg'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              Export DSL
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('import')
                setError(null)
              }}
              className={`rounded-md px-2.5 py-1 text-[12px] font-semibold ${
                tab === 'import'
                  ? 'bg-kumi-accent text-kumi-accent-fg'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              Import DSL
            </button>
          </div>
          <button
            type="button"
            aria-label="Close DSL dialog"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover"
          >
            <X size={14} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'export' ? (
            <div className="space-y-3">
              <pre className="m-0 max-h-80 overflow-auto rounded-lg border border-kumi-border bg-kumi-surface-subtle p-3 font-mono text-[11px] leading-relaxed text-kumi-fg">
                <code>{dslJson}</code>
              </pre>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(dslJson).catch(() => {
                        // Why: Clipboard write may be blocked in non-secure contexts or headless runs.
                      })
                    }
                    setCopied(true)
                    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
                    copyTimerRef.current = window.setTimeout(() => {
                      copyTimerRef.current = null
                      setCopied(false)
                    }, 1500)
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-kumi-border bg-kumi-surface px-3 text-[12px] font-medium hover:bg-kumi-surface-hover"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copied ? 'Copied JSON' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-kumi-accent px-3 text-[12px] font-semibold text-kumi-accent-fg hover:opacity-90"
                >
                  <Download size={13} />
                  <span>Download .json</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                rows={12}
                value={importDraft}
                placeholder="Paste exported Kumi workflow DSL JSON here…"
                spellCheck={false}
                onChange={(e) => {
                  setImportDraft(e.target.value)
                  setError(null)
                }}
                className="w-full rounded-lg border border-kumi-border bg-kumi-surface-subtle p-3 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
              />
              {error ? (
                <div role="alert" className="text-[11.5px] text-kumi-danger">
                  {error}
                </div>
              ) : null}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded-md border border-kumi-border px-3 text-[12px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const err = onImportJson(importDraft)
                    if (err) {
                      setError(err)
                    } else {
                      onClose()
                    }
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-kumi-accent px-3 text-[12px] font-semibold text-kumi-accent-fg hover:opacity-90"
                >
                  <Upload size={13} />
                  <span>Load Workflow</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function getPeerJumpTarget(peer: CanvasCollaborator): {
  readonly nodeId?: string
  readonly cursor?: CanvasPoint
} {
  if (peer.editingNodeId) return { nodeId: peer.editingNodeId }
  if (peer.selectedNodeIds && peer.selectedNodeIds.length > 0) {
    return { nodeId: peer.selectedNodeIds[0] }
  }
  if (peer.cursor) return { cursor: peer.cursor }
  return {}
}
