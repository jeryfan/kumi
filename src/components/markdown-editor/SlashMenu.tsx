'use client'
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
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref
} from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  type MarkdownSlashCommand,
  type MarkdownSlashCommandLabels
} from './types.js'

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

export type SlashMenuSlot =
  | 'root'
  | 'empty'
  | 'group'
  | 'groupLabel'
  | 'item'
  | 'icon'
  | 'text'
  | 'label'
  | 'description'

export interface SlashMenuProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSelect'
> {
  readonly open: boolean
  readonly commands: readonly MarkdownSlashCommand[]
  readonly activeIndex: number
  readonly onActiveIndexChange: (index: number) => void
  readonly onSelect: (command: MarkdownSlashCommand) => void
  readonly listboxId: string
  readonly position: SlashMenuPosition
  readonly ariaLabel?: string
  readonly emptyLabel?: string
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<SlashMenuSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

interface SlashCommandSection {
  readonly group?: string
  readonly items: readonly { readonly command: MarkdownSlashCommand; readonly index: number }[]
}

const CURSOR_TOKEN = '{{cursor}}'

/** Builds the built-in Markdown slash commands using optional localized labels/descriptions. */
export function createDefaultMarkdownSlashCommands(
  customLabels?: Partial<MarkdownSlashCommandLabels>
): readonly MarkdownSlashCommand[] {
  const labels = {
    slashHeading1Label:
      customLabels?.slashHeading1Label ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading1Label,
    slashHeading1Description:
      customLabels?.slashHeading1Description ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading1Description,
    slashHeading2Label:
      customLabels?.slashHeading2Label ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading2Label,
    slashHeading2Description:
      customLabels?.slashHeading2Description ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading2Description,
    slashHeading3Label:
      customLabels?.slashHeading3Label ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading3Label,
    slashHeading3Description:
      customLabels?.slashHeading3Description ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashHeading3Description,
    slashChecklistLabel:
      customLabels?.slashChecklistLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashChecklistLabel,
    slashChecklistDescription:
      customLabels?.slashChecklistDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashChecklistDescription,
    slashCalloutLabel:
      customLabels?.slashCalloutLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashCalloutLabel,
    slashCalloutDescription:
      customLabels?.slashCalloutDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashCalloutDescription,
    slashCodeBlockLabel:
      customLabels?.slashCodeBlockLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashCodeBlockLabel,
    slashCodeBlockDescription:
      customLabels?.slashCodeBlockDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashCodeBlockDescription,
    slashTableLabel:
      customLabels?.slashTableLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashTableLabel,
    slashTableDescription:
      customLabels?.slashTableDescription ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashTableDescription,
    slashTableSnippet:
      customLabels?.slashTableSnippet ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashTableSnippet,
    slashBulletListLabel:
      customLabels?.slashBulletListLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashBulletListLabel,
    slashBulletListDescription:
      customLabels?.slashBulletListDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashBulletListDescription,
    slashOrderedListLabel:
      customLabels?.slashOrderedListLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashOrderedListLabel,
    slashOrderedListDescription:
      customLabels?.slashOrderedListDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashOrderedListDescription,
    slashQuoteLabel:
      customLabels?.slashQuoteLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashQuoteLabel,
    slashQuoteDescription:
      customLabels?.slashQuoteDescription ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashQuoteDescription,
    slashDividerLabel:
      customLabels?.slashDividerLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashDividerLabel,
    slashDividerDescription:
      customLabels?.slashDividerDescription ??
      DEFAULT_MARKDOWN_EDITOR_LABELS.slashDividerDescription
  }

  return [
    {
      id: 'heading-1',
      label: labels.slashHeading1Label,
      description: labels.slashHeading1Description,
      keywords: ['h1', 'title', 'heading', 'header'],
      icon: <Heading1 size={15} aria-hidden="true" />,
      insertText: '# {{cursor}}'
    },
    {
      id: 'heading-2',
      label: labels.slashHeading2Label,
      description: labels.slashHeading2Description,
      keywords: ['h2', 'subtitle', 'heading'],
      icon: <Heading2 size={15} aria-hidden="true" />,
      insertText: '## {{cursor}}'
    },
    {
      id: 'heading-3',
      label: labels.slashHeading3Label,
      description: labels.slashHeading3Description,
      keywords: ['h3', 'heading'],
      icon: <Heading3 size={15} aria-hidden="true" />,
      insertText: '### {{cursor}}'
    },
    {
      id: 'checklist',
      label: labels.slashChecklistLabel,
      description: labels.slashChecklistDescription,
      keywords: ['todo', 'task', 'checkbox', 'check', 'checklist'],
      icon: <ListChecks size={15} aria-hidden="true" />,
      insertText: '- [ ] {{cursor}}'
    },
    {
      id: 'callout',
      label: labels.slashCalloutLabel,
      description: labels.slashCalloutDescription,
      keywords: ['note', 'tip', 'warning', 'alert', 'info', 'callout'],
      icon: <Info size={15} aria-hidden="true" />,
      insertText: '> [!NOTE]\n> {{cursor}}'
    },
    {
      id: 'code-block',
      label: labels.slashCodeBlockLabel,
      description: labels.slashCodeBlockDescription,
      keywords: ['code', 'fence', 'snippet', 'pre', 'ts'],
      icon: <SquareCode size={15} aria-hidden="true" />,
      insertText: '```ts\n{{cursor}}\n```'
    },
    {
      id: 'table',
      label: labels.slashTableLabel,
      description: labels.slashTableDescription,
      keywords: ['table', 'grid', 'columns', 'matrix'],
      icon: <Table2 size={15} aria-hidden="true" />,
      insertText: labels.slashTableSnippet
    },
    {
      id: 'bullet-list',
      label: labels.slashBulletListLabel,
      description: labels.slashBulletListDescription,
      keywords: ['ul', 'list', 'bullet', 'unordered'],
      icon: <List size={15} aria-hidden="true" />,
      insertText: '- {{cursor}}'
    },
    {
      id: 'ordered-list',
      label: labels.slashOrderedListLabel,
      description: labels.slashOrderedListDescription,
      keywords: ['ol', 'list', 'number', 'ordered'],
      icon: <ListOrdered size={15} aria-hidden="true" />,
      insertText: '1. {{cursor}}'
    },
    {
      id: 'quote',
      label: labels.slashQuoteLabel,
      description: labels.slashQuoteDescription,
      keywords: ['blockquote', 'quote', 'citation'],
      icon: <Quote size={15} aria-hidden="true" />,
      insertText: '> {{cursor}}'
    },
    {
      id: 'divider',
      label: labels.slashDividerLabel,
      description: labels.slashDividerDescription,
      keywords: ['hr', 'rule', 'line', 'separator', 'divider'],
      icon: <Minus size={15} aria-hidden="true" />,
      insertText: '---\n\n{{cursor}}'
    }
  ]
}

export const DEFAULT_MARKDOWN_SLASH_COMMANDS: readonly MarkdownSlashCommand[] =
  createDefaultMarkdownSlashCommands()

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
  customCommands?: readonly MarkdownSlashCommand[],
  baseCommands: readonly MarkdownSlashCommand[] = DEFAULT_MARKDOWN_SLASH_COMMANDS
): readonly MarkdownSlashCommand[] {
  if (!customCommands || customCommands.length === 0) {
    return baseCommands
  }

  const customById = new Map<string, MarkdownSlashCommand>()
  for (const cmd of customCommands) {
    customById.set(cmd.id, cmd)
  }

  const merged: MarkdownSlashCommand[] = []
  const seen = new Set<string>()
  for (const base of baseCommands) {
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

/** Filters slash commands by label, id, description, group, or keywords. */
export function filterSlashCommands(
  commands: readonly MarkdownSlashCommand[],
  query: string
): readonly MarkdownSlashCommand[] {
  const normalized = query.trim().toLowerCase()
  if (normalized.length === 0) return commands

  return commands.filter((cmd) => {
    const haystack = [
      cmd.id,
      cmd.label,
      cmd.description ?? '',
      cmd.group ?? '',
      ...(cmd.keywords ?? [])
    ]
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
  classNames,
  className,
  style,
  onMouseDown,
  ref,
  ...rest
}: SlashMenuProps): ReactNode {
  const { dir } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const resolvedAriaLabel = ariaLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashMenuLabel
  const resolvedEmptyLabel = emptyLabel ?? DEFAULT_MARKDOWN_EDITOR_LABELS.slashMenuEmpty
  const listRef = useRef<HTMLDivElement | null>(null)
  const mergedRef = useMemo(() => mergeRefs(listRef, ref), [ref])
  const sections = useMemo(() => groupSlashCommands(commands), [commands])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-active]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeIndex])

  if (!open) return null

  // Preserve viewport positioning coordinates even in unstyled mode so floating menus stay anchored to the caret.
  const popupStyle: CSSProperties =
    position.placement === 'above' && position.bottom !== undefined
      ? {
          position: 'fixed',
          bottom: `${position.bottom}px`,
          left: `${position.left}px`,
          maxHeight: position.maxHeight !== undefined ? `${position.maxHeight}px` : undefined
        }
      : {
          position: 'fixed',
          top: `${position.top}px`,
          left: `${position.left}px`,
          maxHeight: position.maxHeight !== undefined ? `${position.maxHeight}px` : undefined
        }
  const mergedStyle: CSSProperties = style ? { ...popupStyle, ...style } : popupStyle

  const renderCommandOption = (cmd: MarkdownSlashCommand, index: number): ReactNode => {
    const isActive = index === activeIndex
    return (
      <div
        key={cmd.id}
        id={`${listboxId}-opt-${index}`}
        role="option"
        aria-selected={isActive}
        data-slot="item"
        data-active={isActive ? '' : undefined}
        tabIndex={-1}
        onMouseEnter={() => onActiveIndexChange(index)}
        onClick={() => onSelect(cmd)}
        className={cx(!unstyled && 'kumi-md-slash-item', classNames?.item) || undefined}
      >
        {cmd.icon ? (
          <span
            data-slot="icon"
            className={cx(!unstyled && 'kumi-md-slash-icon', classNames?.icon) || undefined}
          >
            {cmd.icon}
          </span>
        ) : null}
        <span
          data-slot="text"
          className={cx(!unstyled && 'kumi-md-slash-text', classNames?.text) || undefined}
        >
          <span
            data-slot="label"
            className={cx(!unstyled && 'kumi-md-slash-label', classNames?.label) || undefined}
          >
            {cmd.label}
          </span>
          {cmd.description ? (
            <span
              data-slot="description"
              className={
                cx(!unstyled && 'kumi-md-slash-desc', classNames?.description) || undefined
              }
            >
              {cmd.description}
            </span>
          ) : null}
        </span>
      </div>
    )
  }

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        data-slot="slash-menu"
        {...rest}
        ref={mergedRef}
        id={listboxId}
        role={rest.role ?? 'listbox'}
        dir={resolvedDir}
        aria-label={
          rest['aria-labelledby'] ? rest['aria-label'] : (rest['aria-label'] ?? resolvedAriaLabel)
        }
        data-kumi-scope={!unstyled ? '' : undefined}
        data-placement={position.placement ?? 'below'}
        style={mergedStyle}
        onMouseDown={(event) => {
          event.preventDefault()
          onMouseDown?.(event)
        }}
        className={cx(!unstyled && 'kumi-md-slash-menu', classNames?.root, className) || undefined}
      >
        {commands.length === 0 ? (
          <div
            data-slot="empty"
            className={cx(!unstyled && 'kumi-md-slash-empty', classNames?.empty) || undefined}
          >
            {resolvedEmptyLabel}
          </div>
        ) : (
          sections.map((section, sectionIndex) => {
            if (section.group) {
              const groupLabelId = sanitizeDomId(
                'kumi-md-slash-group',
                `${listboxId}-${sectionIndex}`
              )
              return (
                <div
                  key={`group-${sectionIndex}-${section.group}`}
                  role="group"
                  aria-labelledby={groupLabelId}
                  data-slot="group"
                  className={cx(!unstyled && 'kumi-md-slash-group', classNames?.group) || undefined}
                >
                  <div
                    id={groupLabelId}
                    role="presentation"
                    data-slot="group-label"
                    className={
                      cx(!unstyled && 'kumi-md-slash-group-label', classNames?.groupLabel) ||
                      undefined
                    }
                  >
                    {section.group}
                  </div>
                  {section.items.map(({ command, index }) => renderCommandOption(command, index))}
                </div>
              )
            }

            return (
              <Fragment key={`ungrouped-${sectionIndex}`}>
                {section.items.map(({ command, index }) => renderCommandOption(command, index))}
              </Fragment>
            )
          })
        )}
      </div>
    </PortalAdapter>
  )
}

function groupSlashCommands(
  commands: readonly MarkdownSlashCommand[]
): readonly SlashCommandSection[] {
  const sections: {
    group?: string
    items: { readonly command: MarkdownSlashCommand; readonly index: number }[]
  }[] = []

  commands.forEach((command, index) => {
    const trimmedGroup = command.group?.trim()
    const group = trimmedGroup && trimmedGroup.length > 0 ? trimmedGroup : undefined
    const last = sections[sections.length - 1]
    if (last && last.group === group) {
      last.items.push({ command, index })
    } else {
      sections.push({ group, items: [{ command, index }] })
    }
  })

  return sections
}
