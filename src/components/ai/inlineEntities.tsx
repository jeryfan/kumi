'use client'
// Internal-only structured inline entity mention token parser and chip renderer for @jeryfan/kumi/ai (not publicly exported).
import { CheckSquare, FileText, Folder, Hash, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import type { AgentInlineEntity, AgentInlineEntityKind, AgentMessage } from './types.js'

export interface InlineEntityMatch {
  readonly entity: AgentInlineEntity
  readonly endIndex: number
}

export interface InlineEntityChipProps {
  readonly entity: AgentInlineEntity
  readonly message: AgentMessage
  readonly onEntityClick?: (entity: AgentInlineEntity, message: AgentMessage) => void
  readonly renderEntityChip?: (entity: AgentInlineEntity, message: AgentMessage) => ReactNode
  readonly className?: string
  readonly unstyled: boolean
}

const MAX_ENTITY_KIND_LENGTH = 7

/**
 * Parses a structured inline entity token (`[[kind:id|label]]`) starting at `from`.
 * Returns `null` for unknown kinds, empty id/label, newlines, or unclosed mid-stream tokens.
 */
export function findEntityToken(text: string, from: number): InlineEntityMatch | null {
  if (text[from] !== '[' || text[from + 1] !== '[') return null

  const kindStart = from + 2
  const colonLimit = Math.min(text.length, kindStart + MAX_ENTITY_KIND_LENGTH + 1)
  let colonIdx = -1
  for (let i = kindStart; i < colonLimit; i += 1) {
    const ch = text[i]
    if (ch === ':') {
      colonIdx = i
      break
    }
    if (!ch || ch < 'a' || ch > 'z') {
      return null
    }
  }
  if (colonIdx === -1) return null

  const kind = parseEntityKind(text.slice(kindStart, colonIdx))
  if (!kind) return null

  let pos = colonIdx + 1
  let pipeIdx = -1
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n' || ch === '\r' || ch === '[' || ch === ']') {
      return null
    }
    if (ch === '|') {
      pipeIdx = pos
      break
    }
    pos += 1
  }
  if (pipeIdx === -1) return null

  const id = text.slice(colonIdx + 1, pipeIdx).trim()
  if (id.length === 0) return null

  pos = pipeIdx + 1
  let bracketDepth = 0
  let closeIdx = -1
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n' || ch === '\r') {
      return null
    }
    if (ch === '[') {
      if (text[pos + 1] === '[') {
        return null
      }
      bracketDepth += 1
      pos += 1
      continue
    }
    if (ch === ']') {
      if (bracketDepth > 0) {
        bracketDepth -= 1
        pos += 1
        continue
      }
      if (text[pos + 1] === ']') {
        closeIdx = pos
        break
      }
    }
    pos += 1
  }
  if (closeIdx === -1) return null

  const label = text.slice(pipeIdx + 1, closeIdx).trim()
  if (label.length === 0) return null

  return {
    entity: { kind, id, label },
    endIndex: closeIdx + 2
  }
}

export function InlineEntityChip({
  entity,
  message,
  onEntityClick,
  renderEntityChip,
  className,
  unstyled
}: InlineEntityChipProps): ReactNode {
  if (renderEntityChip) {
    return renderEntityChip(entity, message)
  }

  const chipClassName = cx(!unstyled && 'kumi-ai-entity-chip', className) || undefined
  const chipBody = (
    <>
      <span className={cx(!unstyled && 'kumi-ai-entity-chip-icon') || undefined} aria-hidden="true">
        {renderEntityIcon(entity.kind)}
      </span>
      <span className={cx(!unstyled && 'kumi-ai-entity-chip-label') || undefined}>
        {entity.label}
      </span>
    </>
  )

  if (!onEntityClick) {
    return (
      <span
        data-slot="entity-chip"
        data-entity-kind={entity.kind}
        data-entity-id={entity.id}
        data-interactive="false"
        className={chipClassName}
      >
        {chipBody}
      </span>
    )
  }

  return (
    <button
      type="button"
      data-slot="entity-chip"
      data-entity-kind={entity.kind}
      data-entity-id={entity.id}
      className={chipClassName}
      onClick={() => onEntityClick(entity, message)}
    >
      {chipBody}
    </button>
  )
}

function parseEntityKind(raw: string): AgentInlineEntityKind | null {
  switch (raw) {
    case 'topic':
    case 'doc':
    case 'agent':
    case 'task':
    case 'project':
      return raw
    default:
      return null
  }
}

function renderEntityIcon(kind: AgentInlineEntityKind): ReactNode {
  switch (kind) {
    case 'topic':
      return <Hash size={11.5} aria-hidden="true" />
    case 'doc':
      return <FileText size={11.5} aria-hidden="true" />
    case 'agent':
      return <Sparkles size={11.5} aria-hidden="true" />
    case 'task':
      return <CheckSquare size={11.5} aria-hidden="true" />
    case 'project':
      return <Folder size={11.5} aria-hidden="true" />
  }
}
