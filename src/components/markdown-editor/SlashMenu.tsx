// Caret-triggered "/" slash block command menu and built-in Markdown block presets for @jeryfan/kumi/markdown-editor.
import {
  Heading1,
  Heading2,
  Heading3,
  Info,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  SquareCode,
  Table2
} from 'lucide-react'
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { MarkdownSlashCommand } from './types.js'

const CURSOR_TOKEN = '{{cursor}}'

export interface SlashTriggerMatch {
  readonly startIndex: number
  readonly endIndex: number
  readonly query: string
}

export interface SlashMenuPosition {
  readonly top: number
  readonly left: number
  readonly bottom?: number
  readonly maxHeight?: number
  readonly placement?: 'above' | 'below'
}

export interface SlashMenuProps {
  readonly open: boolean
  readonly commands: readonly MarkdownSlashCommand[]
  readonly activeIndex: number
  readonly onActiveIndexChange: (index: number) => void
  readonly onSelect: (command: MarkdownSlashCommand) => void
  readonly listboxId: string
  readonly position: SlashMenuPosition
  readonly ariaLabel: string
  readonly emptyLabel: string
  readonly unstyled?: boolean
  readonly className?: string
}

export const DEFAULT_MARKDOWN_SLASH_COMMANDS: readonly MarkdownSlashCommand[] = [
  {
    id: 'heading-1',
    label: 'Heading 1',
    description: 'Large section title',
    keywords: ['h1', 'title', 'heading', 'header'],
    icon: <Heading1 size={15} aria-hidden="true" />,
    insertText: '# {{cursor}}'
  },
  {
    id: 'heading-2',
    label: 'Heading 2',
    description: 'Medium section heading',
    keywords: ['h2', 'subtitle', 'heading'],
    icon: <Heading2 size={15} aria-hidden="true" />,
    insertText: '## {{cursor}}'
  },
  {
    id: 'heading-3',
    label: 'Heading 3',
    description: 'Compact subsection heading',
    keywords: ['h3', 'heading'],
    icon: <Heading3 size={15} aria-hidden="true" />,
    insertText: '### {{cursor}}'
  },
  {
    id: 'checklist',
    label: 'Checklist',
    description: 'Track tasks with interactive checkboxes',
    keywords: ['todo', 'task', 'checkbox', 'check', 'checklist'],
    icon: <ListChecks size={15} aria-hidden="true" />,
    insertText: '- [ ] {{cursor}}'
  },
  {
    id: 'callout',
    label: 'Callout',
    description: 'Highlight a note, tip, or warning',
    keywords: ['note', 'tip', 'warning', 'alert', 'info', 'callout'],
    icon: <Info size={15} aria-hidden="true" />,
    insertText: '> [!NOTE]\n> {{cursor}}'
  },
  {
    id: 'code-block',
    label: 'Code Block',
    description: 'Fenced syntax code snippet',
    keywords: ['code', 'fence', 'snippet', 'pre', 'ts'],
    icon: <SquareCode size={15} aria-hidden="true" />,
    insertText: '```ts\n{{cursor}}\n```'
  },
  {
    id: 'table',
    label: 'Table',
    description: 'Insert a two-column GFM table',
    keywords: ['table', 'grid', 'columns', 'matrix'],
    icon: <Table2 size={15} aria-hidden="true" />,
    insertText: '| Column 1 | Column 2 |\n| --- | --- |\n| {{cursor}} |  |'
  },
  {
    id: 'bullet-list',
    label: 'Bullet List',
    description: 'Create an unordered list',
    keywords: ['ul', 'list', 'bullet', 'unordered'],
    icon: <List size={15} aria-hidden="true" />,
    insertText: '- {{cursor}}'
  },
  {
    id: 'ordered-list',
    label: 'Numbered List',
    description: 'Create an ordered list',
    keywords: ['ol', 'list', 'number', 'ordered'],
    icon: <ListOrdered size={15} aria-hidden="true" />,
    insertText: '1. {{cursor}}'
  },
  {
    id: 'quote',
    label: 'Quote',
    description: 'Capture a quotation block',
    keywords: ['blockquote', 'quote', 'citation'],
    icon: <Quote size={15} aria-hidden="true" />,
    insertText: '> {{cursor}}'
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Insert a horizontal separator',
    keywords: ['hr', 'rule', 'line', 'separator', 'divider'],
    icon: <Minus size={15} aria-hidden="true" />,
    insertText: '---\n\n{{cursor}}'
  }
]

/** Detects an active `/` slash command query immediately preceding the caret. */
export function detectSlashTrigger(value: string, caret: number): SlashTriggerMatch | null {
  if (caret <= 0 || caret > value.length) return null

  const lineStart = value.lastIndexOf('\n', caret - 1) + 1
  const beforeCaretOnLine = value.slice(lineStart, caret)
  const slashRel = beforeCaretOnLine.lastIndexOf('/')
  if (slashRel === -1) return null

  const startIndex = lineStart + slashRel
  if (startIndex > 0) {
    const charBefore = value[startIndex - 1] ?? ''
    if (!/\s/.test(charBefore)) {
      return null
    }
  }

  const query = value.slice(startIndex + 1, caret)
  if (/\s/.test(query)) return null

  return {
    startIndex,
    endIndex: caret,
    query
  }
}

/** Merges built-in slash commands with optional host commands (matching `id` overrides built-in). */
export function mergeSlashCommands(
  customCommands?: readonly MarkdownSlashCommand[]
): readonly MarkdownSlashCommand[] {
  if (!customCommands || customCommands.length === 0) {
    return DEFAULT_MARKDOWN_SLASH_COMMANDS
  }

  const customById = new Map<string, MarkdownSlashCommand>()
  for (const cmd of customCommands) {
    customById.set(cmd.id, cmd)
  }

  const merged: MarkdownSlashCommand[] = []
  const seen = new Set<string>()
  for (const base of DEFAULT_MARKDOWN_SLASH_COMMANDS) {
    const override = customById.get(base.id)
    merged.push(override ?? base)
    seen.add(base.id)
  }
  for (const cmd of customCommands) {
    if (!seen.has(cmd.id)) {
      merged.push(cmd)
      seen.add(cmd.id)
    }
  }
  return merged
}

/** Filters slash commands by label, id, description, or keywords. */
export function filterSlashCommands(
  commands: readonly MarkdownSlashCommand[],
  query: string
): readonly MarkdownSlashCommand[] {
  const normalized = query.trim().toLowerCase()
  if (normalized.length === 0) return commands

  return commands.filter((cmd) => {
    const haystack = [cmd.id, cmd.label, cmd.description ?? '', ...(cmd.keywords ?? [])]
      .join(' ')
      .toLowerCase()
    return haystack.includes(normalized)
  })
}

/** Strips the optional `{{cursor}}` marker from a snippet and returns insertion text plus caret offset. */
export function resolveSlashSnippet(snippet: string): {
  readonly text: string
  readonly cursorOffset: number
} {
  const markerIndex = snippet.indexOf(CURSOR_TOKEN)
  if (markerIndex === -1) {
    return { text: snippet, cursorOffset: snippet.length }
  }
  const text = `${snippet.slice(0, markerIndex)}${snippet.slice(markerIndex + CURSOR_TOKEN.length)}`
  return { text, cursorOffset: markerIndex }
}

export function SlashMenu({
  open,
  commands,
  activeIndex,
  onActiveIndexChange,
  onSelect,
  listboxId,
  position,
  ariaLabel,
  emptyLabel,
  unstyled = false,
  className
}: SlashMenuProps): ReactNode {
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-active]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeIndex])

  if (!open) return null

  const popupStyle: CSSProperties | undefined = unstyled
    ? undefined
    : position.placement === 'above' && position.bottom !== undefined
      ? {
          bottom: `${position.bottom}px`,
          left: `${position.left}px`,
          maxHeight: position.maxHeight !== undefined ? `${position.maxHeight}px` : undefined
        }
      : {
          top: `${position.top}px`,
          left: `${position.left}px`,
          maxHeight: position.maxHeight !== undefined ? `${position.maxHeight}px` : undefined
        }

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel}
        data-placement={position.placement ?? 'below'}
        style={popupStyle}
        onMouseDown={(event) => {
          event.preventDefault()
        }}
        className={cx(!unstyled && 'kumi-md-slash-menu', className) || undefined}
      >
        {commands.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-md-slash-empty') || undefined}>{emptyLabel}</div>
        ) : (
          commands.map((cmd, index) => {
            const isActive = index === activeIndex
            return (
              <button
                key={cmd.id}
                id={`${listboxId}-opt-${index}`}
                type="button"
                role="option"
                aria-selected={isActive}
                data-active={isActive ? '' : undefined}
                tabIndex={-1}
                onMouseEnter={() => onActiveIndexChange(index)}
                onClick={() => onSelect(cmd)}
                className={cx(!unstyled && 'kumi-md-slash-item') || undefined}
              >
                {cmd.icon ? (
                  <span className={cx(!unstyled && 'kumi-md-slash-icon') || undefined}>
                    {cmd.icon}
                  </span>
                ) : null}
                <span className={cx(!unstyled && 'kumi-md-slash-text') || undefined}>
                  <span className={cx(!unstyled && 'kumi-md-slash-label') || undefined}>
                    {cmd.label}
                  </span>
                  {cmd.description ? (
                    <span className={cx(!unstyled && 'kumi-md-slash-desc') || undefined}>
                      {cmd.description}
                    </span>
                  ) : null}
                </span>
              </button>
            )
          })
        )}
      </div>
    </PortalAdapter>
  )
}
