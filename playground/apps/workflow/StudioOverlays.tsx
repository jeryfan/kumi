// Top-bar Online Collaborators popover, Publish popover (with checklist error gate & DSL export/import), Version History drawer (with Draft-vs-Version structural diff & restore confirmation), and DSL modal for Workflow Studio.
import type { CanvasCollaborator, CanvasPoint, CanvasSerializedState } from '@jeryfan/kumi/canvas'
import { CodeEditor } from '@jeryfan/kumi/code-editor'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  FileJson,
  GitCompare,
  History,
  Rocket,
  RotateCcw,
  Tag,
  Trash2,
  Upload,
  Users,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { computeGraphDiff, type GraphStructuralDiff } from './traceUtils.js'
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
        title="Online collaborators & real-time sync"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
      >
        <span className="flex -space-x-1.5">
          {collaborators.slice(0, 3).map((peer) => (
            <span
              key={peer.id}
              className="flex h-4.5 w-4.5 items-center justify-center rounded-full border border-kumi-surface text-[9px] font-bold text-kumi-accent-fg"
              style={{ backgroundColor: peer.color }}
            >
              {peer.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </span>
        <span className="hidden font-mono text-[10.5px] text-kumi-fg-muted xl:inline">
          {remoteCount > 0 ? `${collaborators.length} live` : 'Sync'}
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
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-kumi-accent-fg"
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
              Graph edits, cursors, and variables sync automatically via WebSocket &amp;
              BroadcastChannel.
              {lastSyncedAt ? ` Last sync ${new Date(lastSyncedAt).toLocaleTimeString()}.` : ''}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function DiffBadges({ diff }: { readonly diff: GraphStructuralDiff }): ReactNode {
  if (!diff.hasChanges) {
    return (
      <span className="rounded bg-kumi-success/12 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-kumi-success">
        Matches Draft
      </span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
      {diff.addedNodes.length > 0 ? (
        <span className="rounded bg-kumi-success/14 px-1.5 py-0.5 font-semibold text-kumi-success">
          +{diff.addedNodes.length} node{diff.addedNodes.length === 1 ? '' : 's'}
        </span>
      ) : null}
      {diff.removedNodes.length > 0 ? (
        <span className="rounded bg-kumi-danger/14 px-1.5 py-0.5 font-semibold text-kumi-danger">
          -{diff.removedNodes.length} node{diff.removedNodes.length === 1 ? '' : 's'}
        </span>
      ) : null}
      {diff.modifiedNodes.length > 0 ? (
        <span className="rounded bg-kumi-warning/16 px-1.5 py-0.5 font-semibold text-kumi-warning">
          ~{diff.modifiedNodes.length} modified
        </span>
      ) : null}
      {diff.addedEdgeCount > 0 || diff.removedEdgeCount > 0 ? (
        <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-kumi-fg-muted">
          edges +{diff.addedEdgeCount}/-{diff.removedEdgeCount}
        </span>
      ) : null}
    </div>
  )
}

export function PublishPopover({
  versions,
  hasUnpublishedChanges,
  errorIssueCount,
  isPublishing,
  saveState,
  isSignedIn,
  onPublish,
  onSaveDraft,
  onOpenVersions,
  onOpenDsl,
  onOpenChecklist
}: {
  readonly versions: readonly WorkflowVersionSnapshot[]
  readonly hasUnpublishedChanges: boolean
  readonly errorIssueCount: number
  readonly isPublishing: boolean
  readonly saveState: 'idle' | 'saving' | 'saved'
  readonly isSignedIn: boolean
  readonly onPublish: (label: string, notes: string) => Promise<void> | void
  readonly onSaveDraft: () => Promise<void> | void
  readonly onOpenVersions: () => void
  readonly onOpenDsl: () => void
  readonly onOpenChecklist: () => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const containerRef = useRef<HTMLDivElement | null>(null)
  useDismissibleLayer(containerRef, open, () => setOpen(false))

  const nextDefaultTag = `v1.${versions.length}`
  const latestVersion = versions[0] ?? null
  const blocked = errorIssueCount > 0

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev)
          if (!label) setLabel(nextDefaultTag)
        }}
        className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg shadow-2xs transition-opacity hover:opacity-90"
      >
        <Rocket size={11.5} aria-hidden="true" />
        <span>Publish</span>
        {hasUnpublishedChanges ? (
          <span
            aria-label="Unpublished draft changes"
            className="h-1.5 w-1.5 rounded-full bg-kumi-warning"
          />
        ) : null}
        <ChevronDown size={11} aria-hidden="true" />
      </button>

      {open ? (
        <div className="absolute end-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-kumi-border-strong bg-kumi-surface p-3 shadow-xl">
          <div className="mb-2.5 flex items-center justify-between">
            <div>
              <div className="text-[12.5px] font-semibold text-kumi-fg">Publish Workflow</div>
              <div className="text-[10.5px] text-kumi-fg-muted">
                {latestVersion
                  ? `Latest: ${latestVersion.label} · ${latestVersion.createdAt}`
                  : 'No published versions yet'}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close publish menu"
              onClick={() => setOpen(false)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover"
            >
              <X size={12.5} />
            </button>
          </div>

          {blocked ? (
            <div
              role="alert"
              className="mb-2.5 flex flex-col gap-1.5 rounded-lg border border-kumi-danger/35 bg-kumi-danger/8 p-2.5 text-[11px] text-kumi-danger"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle size={12.5} aria-hidden="true" />
                <span>
                  Publish blocked ({errorIssueCount} checklist error
                  {errorIssueCount === 1 ? '' : 's'})
                </span>
              </div>
              <p className="m-0 text-[10.5px] text-kumi-fg-muted">
                Resolve all graph errors before publishing a snapshot.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  onOpenChecklist()
                }}
                className="self-start rounded-md border border-kumi-danger/40 bg-kumi-surface px-2 py-1 text-[10.5px] font-semibold text-kumi-danger hover:bg-kumi-danger/10"
              >
                Open Checklist
              </button>
            </div>
          ) : null}

          <div className="space-y-2">
            <input
              type="text"
              value={label}
              disabled={blocked || isPublishing}
              placeholder={nextDefaultTag}
              aria-label="Publish version tag"
              onChange={(event) => setLabel(event.target.value)}
              className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface-subtle px-2.5 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring disabled:opacity-50"
            />
            <input
              type="text"
              value={notes}
              disabled={blocked || isPublishing}
              placeholder="Release notes (optional)…"
              aria-label="Publish release notes"
              onChange={(event) => setNotes(event.target.value)}
              className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface-subtle px-2.5 text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring disabled:opacity-50"
            />
            <button
              type="button"
              disabled={blocked || isPublishing}
              onClick={() => {
                const tag = label.trim() || nextDefaultTag
                void Promise.resolve(onPublish(tag, notes.trim())).then(() => {
                  setLabel(`v1.${versions.length + 1}`)
                  setNotes('')
                  setOpen(false)
                })
              }}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-kumi-accent text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Rocket size={12} aria-hidden="true" />
              <span>
                {isPublishing
                  ? 'Publishing…'
                  : isSignedIn
                    ? 'Publish to Cloud'
                    : 'Save Local Snapshot'}
              </span>
            </button>
          </div>

          <div className="mt-2.5 flex flex-col gap-1 border-t border-kumi-border pt-2">
            <button
              type="button"
              disabled={saveState === 'saving'}
              onClick={() => {
                void onSaveDraft()
              }}
              className="flex h-7.5 w-full items-center justify-between rounded-md px-2 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              <span className="inline-flex items-center gap-1.5">
                <Cloud size={12.5} className="text-kumi-fg-muted" />
                <span>Save Cloud Draft</span>
              </span>
              <span className="font-mono text-[10px] text-kumi-fg-muted">
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'PUT'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onOpenVersions()
              }}
              className="flex h-7.5 w-full items-center justify-between rounded-md px-2 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              <span className="inline-flex items-center gap-1.5">
                <History size={12.5} className="text-kumi-fg-muted" />
                <span>Version History &amp; Diff</span>
              </span>
              <span className="font-mono text-[10px] text-kumi-fg-muted">{versions.length}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onOpenDsl()
              }}
              className="flex h-7.5 w-full items-center justify-between rounded-md px-2 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              <span className="inline-flex items-center gap-1.5">
                <FileJson size={12.5} className="text-kumi-fg-muted" />
                <span>Export / Import DSL JSON</span>
              </span>
              <span className="font-mono text-[10px] text-kumi-fg-muted">.json</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function VersionHistoryDrawer({
  versions,
  currentGraph,
  errorIssueCount,
  isPublishing = false,
  onOpenChecklist,
  onPublish,
  onRestore,
  onDelete,
  onClose
}: {
  readonly versions: readonly WorkflowVersionSnapshot[]
  readonly currentGraph: CanvasSerializedState
  readonly errorIssueCount: number
  readonly isPublishing?: boolean
  readonly onOpenChecklist?: () => void
  readonly onPublish: (label: string, notes: string) => Promise<void> | void
  readonly onRestore: (snapshot: WorkflowVersionSnapshot) => void
  readonly onDelete: (id: string) => void
  readonly onClose: () => void
}): ReactNode {
  const [label, setLabel] = useState(`v1.${versions.length}`)
  const [notes, setNotes] = useState('')
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null)
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null)

  const latestDiff = useMemo(
    () => (versions[0] ? computeGraphDiff(currentGraph, versions[0].graph) : null),
    [currentGraph, versions]
  )

  const blocked = errorIssueCount > 0

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-lg">
      <div className="flex items-center justify-between border-b border-kumi-border px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <History size={14} />
          <span className="text-[13px] font-semibold">Version History</span>
          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            {versions.length}
          </span>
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
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
            Publish Snapshot
          </span>
          {blocked ? (
            <button
              type="button"
              onClick={onOpenChecklist}
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-kumi-danger hover:underline"
            >
              <AlertTriangle size={11} />
              <span>{errorIssueCount} blocking error(s)</span>
            </button>
          ) : null}
        </div>
        <input
          type="text"
          value={label}
          disabled={blocked || isPublishing}
          placeholder={`v1.${versions.length}`}
          aria-label="Version tag"
          onChange={(e) => setLabel(e.target.value)}
          className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring disabled:opacity-50"
        />
        <input
          type="text"
          value={notes}
          disabled={blocked || isPublishing}
          placeholder="Release notes (optional)…"
          aria-label="Release notes"
          onChange={(e) => setNotes(e.target.value)}
          className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring disabled:opacity-50"
        />
        <button
          type="button"
          disabled={blocked || isPublishing}
          onClick={() => {
            const clean = label.trim() || `v1.${versions.length}`
            void Promise.resolve(onPublish(clean, notes.trim())).then(() => {
              setLabel(`v1.${versions.length + 1}`)
              setNotes('')
            })
          }}
          className="flex h-7.5 w-full items-center justify-center gap-1.5 rounded-md bg-kumi-accent text-[11.5px] font-semibold text-kumi-accent-fg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Tag size={11.5} />
          <span>{isPublishing ? 'Publishing…' : 'Publish New Version'}</span>
        </button>
      </div>

      {/* Snapshot List with Draft-vs-Version Diff */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        <div className="space-y-1.5 rounded-lg border border-kumi-ring/40 bg-kumi-ring/8 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-kumi-fg">Current Working Draft</span>
            <span className="rounded-full bg-kumi-ring/20 px-2 py-0.5 text-[10px] font-semibold text-kumi-ring">
              Active
            </span>
          </div>
          <div className="font-mono text-[10px] text-kumi-fg-muted">
            {currentGraph.nodes.length} nodes · {currentGraph.edges.length} edges
          </div>
          {latestDiff ? (
            <div className="pt-0.5">
              <DiffBadges diff={latestDiff} />
            </div>
          ) : null}
        </div>

        {versions.map((ver) => {
          const diff = computeGraphDiff(currentGraph, ver.graph)
          const diffExpanded = expandedDiffId === ver.id
          const confirmingRestore = confirmRestoreId === ver.id

          return (
            <div
              key={ver.id}
              className="space-y-1.5 rounded-lg border border-kumi-border bg-kumi-surface-subtle p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[12px] font-semibold text-kumi-fg">
                  {ver.label}
                </span>
                <span className="truncate font-mono text-[10px] text-kumi-fg-muted">
                  {ver.createdAt}
                </span>
              </div>
              {ver.notes ? <p className="m-0 text-[11px] text-kumi-fg-muted">{ver.notes}</p> : null}

              <DiffBadges diff={diff} />

              <div className="flex items-center justify-between pt-1">
                <span className="font-mono text-[10px] text-kumi-fg-muted">
                  {ver.graph.nodes.length} nodes · {ver.graph.edges.length} edges
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-expanded={diffExpanded}
                    onClick={() => setExpandedDiffId((prev) => (prev === ver.id ? null : ver.id))}
                    className="inline-flex h-6 items-center gap-1 rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10.5px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
                  >
                    <GitCompare size={10.5} />
                    <span>Diff</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRestoreId((prev) => (prev === ver.id ? null : ver.id))
                      setExpandedDiffId(ver.id)
                    }}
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

              {diffExpanded ? (
                <div className="mt-1.5 space-y-1.5 rounded-md border border-kumi-border bg-kumi-surface p-2 text-[10.5px]">
                  <div className="font-semibold text-kumi-fg">
                    Draft vs {ver.label} Structural Diff
                  </div>
                  {!diff.hasChanges ? (
                    <div className="text-kumi-fg-muted">
                      No structural or configuration differences from Draft.
                    </div>
                  ) : (
                    <div className="space-y-1 font-mono text-[10px]">
                      {diff.addedNodes.map((n) => (
                        <div key={`add-${n.id}`} className="text-kumi-success">
                          + Only in Draft: {n.title} ({n.type})
                        </div>
                      ))}
                      {diff.removedNodes.map((n) => (
                        <div key={`rem-${n.id}`} className="text-kumi-danger">
                          − Only in {ver.label}: {n.title} ({n.type})
                        </div>
                      ))}
                      {diff.modifiedNodes.map((n) => (
                        <div key={`mod-${n.id}`} className="text-kumi-warning">
                          ~ Changed: {n.title} ({n.type})
                        </div>
                      ))}
                      {diff.addedEdgeCount > 0 || diff.removedEdgeCount > 0 ? (
                        <div className="text-kumi-fg-muted">
                          Edges delta: +{diff.addedEdgeCount} added / −{diff.removedEdgeCount}{' '}
                          removed
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}

              {confirmingRestore ? (
                <div className="mt-1.5 flex flex-col gap-1.5 rounded-md border border-kumi-warning/45 bg-kumi-warning/10 p-2 text-[11px]">
                  <div className="font-semibold text-kumi-fg">
                    Replace current draft with {ver.label}?
                  </div>
                  <div className="text-[10.5px] text-kumi-fg-muted">
                    Restores {ver.graph.nodes.length} nodes, {ver.graph.edges.length} edges,{' '}
                    {ver.envVars.length} ENV &amp; {ver.convVars.length} CONV vars.
                  </div>
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreId(null)}
                      className="h-6 rounded border border-kumi-border bg-kumi-surface px-2 text-[10.5px] text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRestore(ver)
                        setConfirmRestoreId(null)
                      }}
                      className="h-6 rounded bg-kumi-accent px-2.5 text-[10.5px] font-semibold text-kumi-accent-fg hover:opacity-90"
                    >
                      Confirm Restore
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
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
    link.download = 'beacon-workflow-dsl.json'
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
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-kumi-border bg-kumi-surface shadow-2xl"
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
              <CodeEditor
                value={dslJson}
                language="json"
                readOnly
                minHeight={260}
                maxHeight={380}
                ariaLabel="Exported Workflow DSL JSON"
              />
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
              <CodeEditor
                value={importDraft}
                language="json"
                minHeight={260}
                maxHeight={360}
                placeholder="Paste exported Beacon workflow DSL JSON here…"
                ariaLabel="Import Workflow DSL JSON"
                onValueChange={(next) => {
                  setImportDraft(next)
                  setError(null)
                }}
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
