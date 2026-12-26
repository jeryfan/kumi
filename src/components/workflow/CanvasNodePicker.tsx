'use client'
// Searchable, categorized Node Picker popover and reusable panel shared across operator rail, dock, edge midpoints, node ports, containers, and wire drop-on-pane.
import { Search, StickyNote, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import { PopoverAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { WorkflowNodeCatalogItem } from './types.js'

export interface CanvasNodePickerProps {
  readonly trigger: ReactElement
  readonly catalog: readonly WorkflowNodeCatalogItem[]
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly side?: 'top' | 'bottom' | 'left' | 'right'
  readonly align?: 'start' | 'center' | 'end'
  readonly sideOffset?: number
  readonly title?: string
  readonly searchPlaceholder?: string
  readonly clearSearchLabel?: string
  readonly defaultCategoryLabel?: string
  readonly noteCategoryLabel?: string
  readonly containerBadgeLabel?: string
  readonly emptyText?: string
  readonly showNoteAction?: boolean
  readonly noteActionLabel?: string
  readonly noteActionDescription?: string
  readonly onSelectNode: (item: WorkflowNodeCatalogItem) => void
  readonly onAddNote?: () => void
  readonly unstyled: boolean
  readonly ariaLabel: string
}

export interface CanvasNodePickerPanelProps {
  readonly catalog: readonly WorkflowNodeCatalogItem[]
  readonly open: boolean
  readonly title?: string
  readonly searchPlaceholder?: string
  readonly clearSearchLabel?: string
  readonly defaultCategoryLabel?: string
  readonly noteCategoryLabel?: string
  readonly containerBadgeLabel?: string
  readonly emptyText?: string
  readonly showNoteAction?: boolean
  readonly noteActionLabel?: string
  readonly noteActionDescription?: string
  readonly onSelectNode: (item: WorkflowNodeCatalogItem) => void
  readonly onAddNote?: () => void
  readonly onRequestClose: () => void
  readonly unstyled: boolean
  readonly ariaLabel: string
}

interface PickerEntry {
  readonly key: string
  readonly category: string
  readonly label: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly tone?: string
  readonly accentColor?: string
  readonly isContainer?: boolean
  readonly onChoose: () => void
}

export function CanvasNodePicker({
  trigger,
  catalog,
  open: controlledOpen,
  onOpenChange,
  side = 'right',
  align = 'start',
  sideOffset = 8,
  title,
  searchPlaceholder = 'Search nodes…',
  clearSearchLabel = 'Clear search',
  defaultCategoryLabel = 'Nodes',
  noteCategoryLabel = 'Annotation',
  containerBadgeLabel = 'Sub-flow',
  emptyText = 'No matching nodes.',
  showNoteAction = false,
  noteActionLabel = 'Sticky Note',
  noteActionDescription = 'Add a freeform annotation card',
  onSelectNode,
  onAddNote,
  unstyled,
  ariaLabel
}: CanvasNodePickerProps): ReactNode {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen

  const setOpen = useCallback(
    (next: boolean): void => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next)
      }
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange]
  )

  return (
    <PopoverAdapter
      trigger={trigger}
      open={open}
      onOpenChange={setOpen}
      side={side}
      align={align}
      sideOffset={sideOffset}
      unstyled={unstyled}
      ariaLabel={ariaLabel}
      popupClassName={cx(!unstyled && 'kumi-canvas-node-picker') || undefined}
    >
      <CanvasNodePickerPanel
        catalog={catalog}
        open={open}
        title={title}
        searchPlaceholder={searchPlaceholder}
        clearSearchLabel={clearSearchLabel}
        defaultCategoryLabel={defaultCategoryLabel}
        noteCategoryLabel={noteCategoryLabel}
        containerBadgeLabel={containerBadgeLabel}
        emptyText={emptyText}
        showNoteAction={showNoteAction}
        noteActionLabel={noteActionLabel}
        noteActionDescription={noteActionDescription}
        onSelectNode={onSelectNode}
        onAddNote={onAddNote}
        onRequestClose={() => setOpen(false)}
        unstyled={unstyled}
        ariaLabel={ariaLabel}
      />
    </PopoverAdapter>
  )
}

export function CanvasNodePickerPanel({
  catalog,
  open,
  title,
  searchPlaceholder = 'Search nodes…',
  clearSearchLabel = 'Clear search',
  defaultCategoryLabel = 'Nodes',
  noteCategoryLabel = 'Annotation',
  containerBadgeLabel = 'Sub-flow',
  emptyText = 'No matching nodes.',
  showNoteAction = false,
  noteActionLabel = 'Sticky Note',
  noteActionDescription = 'Add a freeform annotation card',
  onSelectNode,
  onAddNote,
  onRequestClose,
  unstyled,
  ariaLabel
}: CanvasNodePickerPanelProps): ReactNode {
  const idPrefix = useId()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const entries = useMemo<readonly PickerEntry[]>(() => {
    const trimmed = query.trim().toLowerCase()
    const list: PickerEntry[] = []

    for (const item of catalog) {
      const cat = item.category ?? defaultCategoryLabel
      if (trimmed) {
        const hay = `${item.label} ${item.type} ${cat} ${item.description ?? ''}`.toLowerCase()
        if (!hay.includes(trimmed)) continue
      }
      list.push({
        key: `node:${item.type}`,
        category: cat,
        label: item.label,
        description: item.description,
        icon: item.icon,
        tone: item.tone ?? 'neutral',
        accentColor: item.accentColor,
        isContainer: item.variant === 'container',
        onChoose: () => {
          onSelectNode(item)
          onRequestClose()
        }
      })
    }

    if (showNoteAction && onAddNote) {
      const noteHay =
        `${noteActionLabel} ${noteActionDescription} ${noteCategoryLabel} note annotation`.toLowerCase()
      if (!trimmed || noteHay.includes(trimmed)) {
        list.push({
          key: 'special:note',
          category: noteCategoryLabel,
          label: noteActionLabel,
          description: noteActionDescription,
          icon: <StickyNote size={14} aria-hidden="true" />,
          tone: 'warning',
          onChoose: () => {
            onAddNote()
            onRequestClose()
          }
        })
      }
    }

    return list
  }, [
    catalog,
    query,
    defaultCategoryLabel,
    noteCategoryLabel,
    showNoteAction,
    noteActionLabel,
    noteActionDescription,
    onSelectNode,
    onAddNote,
    onRequestClose
  ])

  const groupedEntries = useMemo(() => {
    const groups = new Map<
      string,
      Array<{ readonly entry: PickerEntry; readonly flatIndex: number }>
    >()
    entries.forEach((entry, flatIndex) => {
      const bucket = groups.get(entry.category) ?? []
      bucket.push({ entry, flatIndex })
      groups.set(entry.category, bucket)
    })
    return Array.from(groups.entries())
  }, [entries])

  const clampedIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : -1
  const listId = `${idPrefix}-listbox`
  const activeOptionId = clampedIndex >= 0 ? `${idPrefix}-opt-${clampedIndex}` : undefined

  useEffect(() => {
    if (!open || !activeOptionId) return
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[id="${activeOptionId}"]`)
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }, [open, activeOptionId])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (entries.length > 0) {
        setActiveIndex((prev) => (prev + 1) % entries.length)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (entries.length > 0) {
        setActiveIndex((prev) => (prev - 1 + entries.length) % entries.length)
      }
    } else if (event.key === 'Home') {
      event.preventDefault()
      if (entries.length > 0) setActiveIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      if (entries.length > 0) setActiveIndex(entries.length - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = clampedIndex >= 0 ? entries[clampedIndex] : undefined
      target?.onChoose()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      if (query) {
        setQuery('')
      } else {
        onRequestClose()
      }
    }
  }

  return (
    <div
      className={cx(!unstyled && 'kumi-canvas-node-picker-inner') || undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {title ? (
        <div className={cx(!unstyled && 'kumi-canvas-node-picker-title') || undefined}>{title}</div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-canvas-node-picker-search') || undefined}>
        <Search
          size={13}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-canvas-node-picker-search-icon') || undefined}
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          value={query}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className={cx(!unstyled && 'kumi-canvas-node-picker-input') || undefined}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
        />
        {query ? (
          <button
            type="button"
            aria-label={clearSearchLabel}
            className={cx(!unstyled && 'kumi-canvas-node-picker-clear') || undefined}
            onClick={() => {
              setQuery('')
              setActiveIndex(0)
              inputRef.current?.focus()
            }}
          >
            <X size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={ariaLabel}
        className={cx(!unstyled && 'kumi-canvas-node-picker-list') || undefined}
      >
        {groupedEntries.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-canvas-node-picker-empty') || undefined}>
            {emptyText}
          </div>
        ) : (
          groupedEntries.map(([category, groupItems]) => (
            <div
              key={category}
              className={cx(!unstyled && 'kumi-canvas-node-picker-group') || undefined}
            >
              <div className={cx(!unstyled && 'kumi-canvas-node-picker-group-label') || undefined}>
                {category}
              </div>
              {groupItems.map(({ entry, flatIndex }) => {
                const isActive = flatIndex === clampedIndex
                const iconStyle:
                  | (CSSProperties & { '--_kumi-picker-accent'?: string })
                  | undefined = entry.accentColor
                  ? { '--_kumi-picker-accent': entry.accentColor }
                  : undefined
                return (
                  <button
                    key={entry.key}
                    id={`${idPrefix}-opt-${flatIndex}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-active={isActive ? '' : undefined}
                    data-tone={entry.tone}
                    className={cx(!unstyled && 'kumi-canvas-node-picker-item') || undefined}
                    onMouseEnter={() => setActiveIndex(flatIndex)}
                    onClick={entry.onChoose}
                  >
                    <span
                      style={iconStyle}
                      data-has-accent={entry.accentColor ? '' : undefined}
                      className={cx(!unstyled && 'kumi-canvas-node-picker-icon') || undefined}
                      aria-hidden="true"
                    >
                      {entry.icon}
                    </span>
                    <span className={cx(!unstyled && 'kumi-canvas-node-picker-text') || undefined}>
                      <span
                        className={
                          cx(!unstyled && 'kumi-canvas-node-picker-label-row') || undefined
                        }
                      >
                        <span
                          className={cx(!unstyled && 'kumi-canvas-node-picker-label') || undefined}
                        >
                          {entry.label}
                        </span>
                        {entry.isContainer ? (
                          <span
                            className={
                              cx(!unstyled && 'kumi-canvas-node-picker-badge') || undefined
                            }
                          >
                            {containerBadgeLabel}
                          </span>
                        ) : null}
                      </span>
                      {entry.description ? (
                        <span
                          className={cx(!unstyled && 'kumi-canvas-node-picker-desc') || undefined}
                        >
                          {entry.description}
                        </span>
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
