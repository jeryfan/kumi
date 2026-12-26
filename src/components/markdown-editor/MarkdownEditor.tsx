'use client'
// Turnkey Markdown editor with formatting toolbar, "/" slash block menu, TOC outline, split preview, interactive checklists, and document stats (@jeryfan/kumi/markdown-editor).
import {
  Bold,
  Code,
  Columns2,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  ListTree,
  Minus,
  PenLine,
  Quote,
  SquareCode,
  Strikethrough,
  Table2
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject
} from 'react'
import {
  IconButtonAdapter,
  prefersReducedMotion,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, sanitizeDomId } from '../../utils/index.js'
import {
  computeMarkdownStats,
  extractMarkdownHeadings,
  renderMarkdownBlocks,
  toggleMarkdownTaskAtLine
} from './markdownRenderer.js'
import { OutlinePanel } from './OutlinePanel.js'
import {
  createDefaultMarkdownSlashCommands,
  detectSlashTrigger,
  filterSlashCommands,
  mergeSlashCommands,
  resolveSlashSnippet,
  SlashMenu,
  type SlashMenuPosition,
  type SlashTriggerMatch
} from './SlashMenu.js'
import {
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  type MarkdownEditorMode,
  type MarkdownEditorProps,
  type MarkdownHeadingItem,
  type MarkdownSlashCommand
} from './types.js'

const INDENT_UNIT = '  '
const SLASH_MENU_WIDTH = 264
const SLASH_MENU_MAX_HEIGHT = 280
const TASK_LINE_RE = /^([ \t]*)([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*)|[ \t]*)$/
const UNORDERED_LINE_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/
const ORDERED_LINE_RE = /^([ \t]*)(\d+)\.[ \t]+(.*)$/

interface CursorPosition {
  readonly line: number
  readonly column: number
}

interface PendingSelection {
  readonly start: number
  readonly end: number
  readonly focus: boolean
}

interface CaretMirrorNodes {
  readonly mirror: HTMLDivElement
  readonly textNode: Text
  readonly marker: HTMLSpanElement
}

export function MarkdownEditor({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  mode: controlledMode,
  defaultMode = 'split',
  onModeChange,
  showOutline: controlledShowOutline,
  defaultShowOutline = false,
  onShowOutlineChange,
  showOutlineToggle = true,
  toolbar = true,
  statusBar = true,
  syncScroll = true,
  placeholder,
  readOnly = false,
  disabled = false,
  spellCheck = true,
  density: densityProp,
  onSave,
  renderPreview,
  renderCodeBlock,
  highlightCode,
  slashCommands: customSlashCommands,
  enableSlashMenu = true,
  toolbarStart,
  toolbarEnd,
  onLinkClick,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: MarkdownEditorProps): ReactNode {
  const { dir, density: contextDensity } = useKumi()
  const density = densityProp ?? contextDensity
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const rawSlashListboxId = useId()
  const slashListboxId = sanitizeDomId('kumi-md-slash', rawSlashListboxId)

  const labels = useMemo(
    () => ({ ...DEFAULT_MARKDOWN_EDITOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const [uncontrolledMode, setUncontrolledMode] = useState<MarkdownEditorMode>(defaultMode)
  const [uncontrolledShowOutline, setUncontrolledShowOutline] = useState(defaultShowOutline)
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, column: 1 })
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)
  const [slashTrigger, setSlashTrigger] = useState<SlashTriggerMatch | null>(null)
  const [slashActiveIndex, setSlashActiveIndex] = useState(0)
  const [tabFocusMode, setTabFocusMode] = useState(false)
  const [slashPosition, setSlashPosition] = useState<SlashMenuPosition>({
    top: 44,
    left: 24,
    placement: 'below'
  })

  const editorPaneRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const previewPaneRef = useRef<HTMLDivElement | null>(null)
  const modeButtonRefs = useRef<Partial<Record<MarkdownEditorMode, HTMLButtonElement | null>>>({})
  const isComposingRef = useRef(false)
  const tabFocusEscapeRef = useRef(false)
  const pendingSelectionRef = useRef<PendingSelection | null>(null)
  const caretMirrorRef = useRef<CaretMirrorNodes | null>(null)
  const scrollSyncLockRef = useRef<'editor' | 'preview' | null>(null)
  const scrollSyncTimerRef = useRef<number | null>(null)

  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue
  const mode = controlledMode !== undefined ? controlledMode : uncontrolledMode
  const showOutline =
    controlledShowOutline !== undefined ? controlledShowOutline : uncontrolledShowOutline

  const isEditable = !readOnly && !disabled
  const canFormat = isEditable && mode !== 'preview'
  const showFormattingButtons = !readOnly && mode !== 'preview'

  useEffect(
    () => () => {
      if (scrollSyncTimerRef.current !== null) {
        window.clearTimeout(scrollSyncTimerRef.current)
      }
      if (caretMirrorRef.current) {
        caretMirrorRef.current.mirror.remove()
        caretMirrorRef.current = null
      }
    },
    []
  )

  // Restore selection deterministically on the exact commit frame after controlled or uncontrolled edits.
  useIsomorphicLayoutEffect(() => {
    const pending = pendingSelectionRef.current
    if (!pending) return
    pendingSelectionRef.current = null
    const el = textareaRef.current
    if (!el) return
    if (pending.focus) {
      el.focus()
    }
    const clampedStart = clamp(pending.start, 0, el.value.length)
    const clampedEnd = clamp(pending.end, clampedStart, el.value.length)
    el.setSelectionRange(clampedStart, clampedEnd)
  }, [value])

  const setValue = useCallback(
    (next: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
    },
    [controlledValue, onValueChange]
  )

  const setMode = useCallback(
    (next: MarkdownEditorMode) => {
      if (disabled) return
      if (controlledMode === undefined) {
        setUncontrolledMode(next)
      }
      onModeChange?.(next)
      if (next === 'preview') {
        setSlashTrigger(null)
      }
    },
    [disabled, controlledMode, onModeChange]
  )

  const setShowOutline = useCallback(
    (next: boolean) => {
      if (disabled) return
      if (controlledShowOutline === undefined) {
        setUncontrolledShowOutline(next)
      }
      onShowOutlineChange?.(next)
    },
    [disabled, controlledShowOutline, onShowOutlineChange]
  )

  const headings = useMemo(() => extractMarkdownHeadings(value), [value])
  const stats = useMemo(() => computeMarkdownStats(value), [value])

  const defaultSlashCommands = useMemo(() => createDefaultMarkdownSlashCommands(labels), [labels])
  const mergedSlashCommands = useMemo(
    () => mergeSlashCommands(customSlashCommands, defaultSlashCommands),
    [customSlashCommands, defaultSlashCommands]
  )

  // Validate active slash trigger against current value so external resets never leave stale offsets.
  const validSlashTrigger = useMemo<SlashTriggerMatch | null>(() => {
    if (!enableSlashMenu || !isEditable || mode === 'preview' || !slashTrigger) return null
    if (
      slashTrigger.startIndex < 0 ||
      slashTrigger.endIndex > value.length ||
      value[slashTrigger.startIndex] !== '/' ||
      value.slice(slashTrigger.startIndex + 1, slashTrigger.endIndex) !== slashTrigger.query
    ) {
      return null
    }
    return slashTrigger
  }, [enableSlashMenu, isEditable, mode, slashTrigger, value])

  useEffect(() => {
    if (slashTrigger && !validSlashTrigger) {
      setSlashTrigger(null)
    }
  }, [slashTrigger, validSlashTrigger])

  const filteredSlashCommands = useMemo(
    () =>
      validSlashTrigger ? filterSlashCommands(mergedSlashCommands, validSlashTrigger.query) : [],
    [validSlashTrigger, mergedSlashCommands]
  )

  const slashMenuOpen = Boolean(validSlashTrigger)
  const clampedSlashActiveIndex =
    filteredSlashCommands.length > 0
      ? Math.min(slashActiveIndex, filteredSlashCommands.length - 1)
      : -1
  const activeSlashOptionId =
    slashMenuOpen && clampedSlashActiveIndex >= 0
      ? `${slashListboxId}-opt-${clampedSlashActiveIndex}`
      : undefined

  // Derive fallback active heading from cursor position when no explicit heading is highlighted.
  const resolvedActiveHeadingId = useMemo<string | null>(() => {
    const toc = headings.filter((h) => h.level <= 3)
    if (toc.length === 0) return null
    if (activeHeadingId && toc.some((h) => h.id === activeHeadingId)) {
      return activeHeadingId
    }
    let nearest: MarkdownHeadingItem | null = null
    for (const h of toc) {
      if (h.line <= cursor.line) {
        nearest = h
      } else {
        break
      }
    }
    return nearest?.id ?? toc[0]?.id ?? null
  }, [headings, activeHeadingId, cursor.line])

  const updateCursorFromOffset = useCallback(
    (source: string, offset: number) => {
      const nextCursor = computeCursorPosition(source, offset)
      setCursor(nextCursor)

      const toc = headings.filter((h) => h.level <= 3)
      let nearest: MarkdownHeadingItem | null = null
      for (const h of toc) {
        if (h.line <= nextCursor.line) {
          nearest = h
        } else {
          break
        }
      }
      if (nearest) {
        setActiveHeadingId(nearest.id)
      }
    },
    [headings]
  )

  const applyEdit = useCallback(
    (nextValue: string, nextStart: number, nextEnd: number = nextStart, focus = true) => {
      pendingSelectionRef.current = { start: nextStart, end: nextEnd, focus }
      setValue(nextValue)
      updateCursorFromOffset(nextValue, nextEnd)
    },
    [setValue, updateCursorFromOffset]
  )

  const getSelection = useCallback((): { readonly start: number; readonly end: number } => {
    const el = textareaRef.current
    if (!el) return { start: value.length, end: value.length }
    const start = clamp(el.selectionStart ?? value.length, 0, value.length)
    const end = clamp(el.selectionEnd ?? start, start, value.length)
    return { start, end }
  }, [value.length])

  const wrapSelection = useCallback(
    (before: string, after: string, sample: string) => {
      if (!canFormat) return
      const { start, end } = getSelection()
      const selected = value.slice(start, end)

      // Toggle off when the surrounding delimiters match.
      if (
        start >= before.length &&
        value.slice(start - before.length, start) === before &&
        value.slice(end, end + after.length) === after
      ) {
        const next = `${value.slice(0, start - before.length)}${selected}${value.slice(end + after.length)}`
        applyEdit(next, start - before.length, end - before.length)
        return
      }

      if (selected.length > 0) {
        const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`
        applyEdit(next, start + before.length, end + before.length)
      } else {
        const next = `${value.slice(0, start)}${before}${sample}${after}${value.slice(end)}`
        applyEdit(next, start + before.length, start + before.length + sample.length)
      }
    },
    [canFormat, getSelection, value, applyEdit]
  )

  const toggleHeading = useCallback(
    (level: 1 | 2 | 3) => {
      if (!canFormat) return
      const { start, end } = getSelection()
      const { blockStart, blockEnd } = expandToFullLines(value, start, end)
      const lines = value.slice(blockStart, blockEnd).split('\n')
      const targetPrefix = `${'#'.repeat(level)} `

      const allSameLevel = lines.every((line) => line.startsWith(targetPrefix))
      const updated = lines.map((line) => {
        if (allSameLevel) {
          return line.slice(targetPrefix.length)
        }
        const stripped = line.replace(/^#{1,6}[ \t]+/, '')
        return `${targetPrefix}${stripped}`
      })

      const replacement = updated.join('\n')
      const next = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`
      applyEdit(next, blockStart, blockStart + replacement.length)
    },
    [canFormat, getSelection, value, applyEdit]
  )

  const toggleLinePrefix = useCallback(
    (prefix: string) => {
      if (!canFormat) return
      const { start, end } = getSelection()
      const { blockStart, blockEnd } = expandToFullLines(value, start, end)
      const lines = value.slice(blockStart, blockEnd).split('\n')

      const allPrefixed = lines.every((line) => line.startsWith(prefix))
      const updated = lines.map((line) =>
        allPrefixed ? line.slice(prefix.length) : `${prefix}${line}`
      )

      const replacement = updated.join('\n')
      const next = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`
      applyEdit(next, blockStart, blockStart + replacement.length)
    },
    [canFormat, getSelection, value, applyEdit]
  )

  const toggleOrderedList = useCallback(() => {
    if (!canFormat) return
    const { start, end } = getSelection()
    const { blockStart, blockEnd } = expandToFullLines(value, start, end)
    const lines = value.slice(blockStart, blockEnd).split('\n')

    const allOrdered = lines.every((line) => /^\d+\.\s+/.test(line))
    const updated = lines.map((line, index) =>
      allOrdered ? line.replace(/^\d+\.\s+/, '') : `${index + 1}. ${line}`
    )

    const replacement = updated.join('\n')
    const next = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`
    applyEdit(next, blockStart, blockStart + replacement.length)
  }, [canFormat, getSelection, value, applyEdit])

  const insertLink = useCallback(() => {
    if (!canFormat) return
    const { start, end } = getSelection()
    const selected = value.slice(start, end)
    const defaultUrl = 'https://'

    if (selected.length > 0) {
      const snippet = `[${selected}](${defaultUrl})`
      const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`
      const urlStart = start + selected.length + 3
      applyEdit(next, urlStart, urlStart + defaultUrl.length)
    } else {
      const label = labels.linkPlaceholder
      const snippet = `[${label}](${defaultUrl})`
      const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`
      applyEdit(next, start + 1, start + 1 + label.length)
    }
  }, [canFormat, getSelection, value, applyEdit, labels.linkPlaceholder])

  const insertCodeBlock = useCallback(() => {
    if (!canFormat) return
    const { start, end } = getSelection()
    const selected = value.slice(start, end)
    const leadingBreak = start > 0 && value[start - 1] !== '\n' ? '\n' : ''
    const trailingBreak = end < value.length && value[end] !== '\n' ? '\n' : ''

    if (selected.length > 0) {
      const snippet = `${leadingBreak}\`\`\`\n${selected}\n\`\`\`${trailingBreak}`
      const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`
      const innerStart = start + leadingBreak.length + 4
      applyEdit(next, innerStart, innerStart + selected.length)
    } else {
      const snippet = `${leadingBreak}\`\`\`ts\n\n\`\`\`${trailingBreak}`
      const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`
      const caret = start + leadingBreak.length + 6
      applyEdit(next, caret, caret)
    }
  }, [canFormat, getSelection, value, applyEdit])

  const insertBlockSnippet = useCallback(
    (snippet: string) => {
      if (!canFormat) return
      const { start, end } = getSelection()
      const before = value.slice(0, start)
      const after = value.slice(end)
      const needsPrefixNewline = before.length > 0 && !before.endsWith('\n')
      const needsGapNewline = before.length > 0 && !before.endsWith('\n\n')
      const prefix = needsPrefixNewline ? '\n\n' : needsGapNewline ? '\n' : ''
      const suffix = after.length > 0 && !after.startsWith('\n') ? '\n\n' : '\n'
      const inserted = `${prefix}${snippet}${suffix}`
      const next = `${before}${inserted}${after}`
      const caret = before.length + prefix.length + snippet.length
      applyEdit(next, caret, caret)
    },
    [canFormat, getSelection, value, applyEdit]
  )

  const handleSelectSlashCommand = useCallback(
    (command: MarkdownSlashCommand) => {
      if (!canFormat) return
      const currentTrigger = validSlashTrigger
      const customResult = command.onSelect?.()
      const rawSnippet = typeof customResult === 'string' ? customResult : command.insertText

      setSlashTrigger(null)
      setSlashActiveIndex(0)

      if (rawSnippet === undefined) {
        return
      }

      const { text: insertedText, cursorOffset } = resolveSlashSnippet(rawSnippet)
      if (currentTrigger) {
        const before = value.slice(0, currentTrigger.startIndex)
        const after = value.slice(currentTrigger.endIndex)
        const next = `${before}${insertedText}${after}`
        const caret = before.length + cursorOffset
        applyEdit(next, caret, caret)
      } else {
        const { start, end } = getSelection()
        const before = value.slice(0, start)
        const after = value.slice(end)
        const next = `${before}${insertedText}${after}`
        const caret = before.length + cursorOffset
        applyEdit(next, caret, caret)
      }
    },
    [canFormat, validSlashTrigger, value, applyEdit, getSelection]
  )

  const updateSlashPopupPosition = useCallback((el: HTMLTextAreaElement, triggerIndex: number) => {
    const coords = estimateTextareaCaretPosition(el, triggerIndex, caretMirrorRef)
    const rect = el.getBoundingClientRect()
    const viewportWidth =
      typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1024
    const viewportHeight =
      typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 768
    const edgeMargin = 8
    const caretGap = 4

    const caretLineTopVp = rect.top + el.clientTop + coords.lineTop
    const caretBottomVp = rect.top + el.clientTop + coords.top
    const caretLeftVp = rect.left + el.clientLeft + coords.left

    const menuWidth = Math.min(SLASH_MENU_WIDTH, Math.max(160, viewportWidth - edgeMargin * 2))
    const maxLeft = Math.max(edgeMargin, viewportWidth - menuWidth - edgeMargin)
    const left = Math.round(clamp(caretLeftVp, edgeMargin, maxLeft))

    const spaceBelow = viewportHeight - caretBottomVp - edgeMargin
    const spaceAbove = caretLineTopVp - caretGap - edgeMargin
    const shouldFlipAbove = spaceBelow < SLASH_MENU_MAX_HEIGHT && spaceAbove > spaceBelow

    if (shouldFlipAbove) {
      const maxHeight = Math.max(120, Math.min(SLASH_MENU_MAX_HEIGHT, Math.floor(spaceAbove)))
      const bottom = Math.round(
        clamp(
          viewportHeight - (caretLineTopVp - caretGap),
          edgeMargin,
          Math.max(edgeMargin, viewportHeight - edgeMargin)
        )
      )
      const top = Math.round(Math.max(edgeMargin, caretLineTopVp - caretGap - maxHeight))
      setSlashPosition({
        top,
        bottom,
        left,
        maxHeight,
        placement: 'above'
      })
      return
    }

    const maxHeight = Math.max(
      120,
      Math.min(SLASH_MENU_MAX_HEIGHT, Math.floor(Math.max(0, spaceBelow)))
    )
    const top = Math.round(
      clamp(
        caretBottomVp,
        edgeMargin,
        Math.max(edgeMargin, viewportHeight - Math.min(maxHeight, 120) - edgeMargin)
      )
    )
    setSlashPosition({
      top,
      left,
      maxHeight,
      placement: 'below'
    })
  }, [])

  useEffect(() => {
    if (!slashMenuOpen || typeof window === 'undefined') return
    const dismissOnResize = (): void => {
      setSlashTrigger(null)
    }
    const dismissOnScroll = (event: Event): void => {
      const target = event.target
      const listboxEl =
        typeof document !== 'undefined' ? document.getElementById(slashListboxId) : null
      if (listboxEl && target instanceof Node && listboxEl.contains(target)) {
        return
      }
      setSlashTrigger(null)
    }
    window.addEventListener('resize', dismissOnResize)
    window.addEventListener('scroll', dismissOnScroll, true)
    return () => {
      window.removeEventListener('resize', dismissOnResize)
      window.removeEventListener('scroll', dismissOnScroll, true)
    }
  }, [slashListboxId, slashMenuOpen])

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    tabFocusEscapeRef.current = false
    const next = event.target.value
    const caret = event.target.selectionStart ?? next.length
    setValue(next)
    updateCursorFromOffset(next, caret)

    if (!enableSlashMenu || !isEditable || isComposingRef.current) {
      if (slashTrigger) setSlashTrigger(null)
      return
    }

    const nativeEvt = event.nativeEvent
    if (
      typeof InputEvent !== 'undefined' &&
      nativeEvt instanceof InputEvent &&
      nativeEvt.inputType === 'insertFromPaste'
    ) {
      setSlashTrigger(null)
      return
    }

    const detected = detectSlashTrigger(next, caret)
    const needsPositionMeasure =
      detected !== null &&
      (!validSlashTrigger || detected.startIndex !== validSlashTrigger.startIndex)
    setSlashTrigger(detected)
    setSlashActiveIndex(0)
    if (needsPositionMeasure) {
      updateSlashPopupPosition(event.target, detected.startIndex)
    }
  }

  const handleTextareaSelect = (): void => {
    const el = textareaRef.current
    if (!el) return
    const caret = el.selectionStart ?? el.value.length
    updateCursorFromOffset(el.value, caret)

    if (!validSlashTrigger || !enableSlashMenu || !isEditable || isComposingRef.current) return
    if (caret !== el.selectionEnd) {
      setSlashTrigger(null)
      return
    }
    const detected = detectSlashTrigger(el.value, caret)
    if (!detected || detected.startIndex !== validSlashTrigger.startIndex) {
      setSlashTrigger(detected)
      setSlashActiveIndex(0)
      if (detected) {
        updateSlashPopupPosition(el, detected.startIndex)
      }
    }
  }

  const handleTextareaKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
      return
    }

    // 1. Slash menu keyboard navigation
    if (slashMenuOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (filteredSlashCommands.length > 0) {
          setSlashActiveIndex((prev) => (prev + 1) % filteredSlashCommands.length)
        }
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (filteredSlashCommands.length > 0) {
          setSlashActiveIndex(
            (prev) => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
          )
        }
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        tabFocusEscapeRef.current = false
        setSlashTrigger(null)
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey && !event.altKey) || event.key === 'Tab') {
        const picked =
          clampedSlashActiveIndex >= 0 ? filteredSlashCommands[clampedSlashActiveIndex] : undefined
        if (picked) {
          event.preventDefault()
          handleSelectSlashCommand(picked)
          return
        }
        if (event.key === 'Tab') {
          setSlashTrigger(null)
        }
      }
    }

    const mod = event.metaKey || event.ctrlKey
    const lowerKey = event.key.toLowerCase()

    // 2. Save shortcut (Cmd/Ctrl + S) — guarded against readOnly and disabled modes
    if (mod && !event.altKey && lowerKey === 's') {
      event.preventDefault()
      if (!disabled && !readOnly) {
        onSave?.(value)
      }
      return
    }

    // Ctrl+M toggles WCAG 2.1.2 Tab-Focus mode so Tab / Shift+Tab moves focus cleanly out of the editor.
    if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && lowerKey === 'm') {
      if (!disabled) {
        event.preventDefault()
        tabFocusEscapeRef.current = false
        setTabFocusMode((prev) => !prev)
      }
      return
    }

    if (!canFormat) return

    // Escape (when slash menu is closed) arms a one-shot Tab focus exit.
    if (event.key === 'Escape' && !mod && !event.altKey && !event.shiftKey) {
      tabFocusEscapeRef.current = true
      return
    }

    // 3. Inline formatting shortcuts (Cmd/Ctrl + B / I / K)
    if (mod && !event.altKey && !event.shiftKey) {
      if (lowerKey === 'b') {
        event.preventDefault()
        tabFocusEscapeRef.current = false
        wrapSelection('**', '**', labels.boldPlaceholder)
        return
      }
      if (lowerKey === 'i') {
        event.preventDefault()
        tabFocusEscapeRef.current = false
        wrapSelection('*', '*', labels.italicPlaceholder)
        return
      }
      if (lowerKey === 'k') {
        event.preventDefault()
        tabFocusEscapeRef.current = false
        insertLink()
        return
      }
    }

    // 4. Tab / Shift+Tab indent & outdent (yields to native focus traversal when Tab-Focus is armed/active)
    if (event.key === 'Tab' && !mod && !event.altKey) {
      if (tabFocusMode || tabFocusEscapeRef.current) {
        tabFocusEscapeRef.current = false
        return
      }
      event.preventDefault()
      const el = event.currentTarget
      const start = clamp(el.selectionStart ?? 0, 0, value.length)
      const end = clamp(el.selectionEnd ?? start, start, value.length)
      const hasMultiLineSelection = value.slice(start, end).includes('\n')

      if (!event.shiftKey && start === end) {
        const next = `${value.slice(0, start)}${INDENT_UNIT}${value.slice(end)}`
        applyEdit(next, start + INDENT_UNIT.length, start + INDENT_UNIT.length)
        return
      }

      if (event.shiftKey || hasMultiLineSelection) {
        const { blockStart, blockEnd } = expandToFullLines(value, start, end)
        const lines = value.slice(blockStart, blockEnd).split('\n')
        let firstLineDelta = 0
        let totalDelta = 0

        const transformed = lines.map((line, index) => {
          if (event.shiftKey) {
            if (line.startsWith(INDENT_UNIT)) {
              if (index === 0) firstLineDelta = -INDENT_UNIT.length
              totalDelta -= INDENT_UNIT.length
              return line.slice(INDENT_UNIT.length)
            }
            if (line.startsWith('\t') || line.startsWith(' ')) {
              if (index === 0) firstLineDelta = -1
              totalDelta -= 1
              return line.slice(1)
            }
            return line
          }
          if (index === 0) firstLineDelta = INDENT_UNIT.length
          totalDelta += INDENT_UNIT.length
          return `${INDENT_UNIT}${line}`
        })

        const replacement = transformed.join('\n')
        const next = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`
        const nextStart = Math.max(blockStart, start + firstLineDelta)
        const nextEnd = Math.max(nextStart, end + totalDelta)
        applyEdit(next, nextStart, nextEnd)
        return
      }

      // Single-line non-empty selection: indent the selected line
      const { blockStart, blockEnd } = expandToFullLines(value, start, end)
      const replacement = `${INDENT_UNIT}${value.slice(blockStart, blockEnd)}`
      const next = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`
      applyEdit(next, start + INDENT_UNIT.length, end + INDENT_UNIT.length)
      return
    }

    if (!isModifierKey(event.key)) {
      tabFocusEscapeRef.current = false
    }

    // 5. Smart Enter list & checklist continuation (exits empty list item cleanly)
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !mod) {
      const el = event.currentTarget
      const start = clamp(el.selectionStart ?? 0, 0, value.length)
      const end = clamp(el.selectionEnd ?? start, start, value.length)
      if (start !== end) return

      const lineStart = value.lastIndexOf('\n', start - 1) + 1
      const lineEndIndex = value.indexOf('\n', start)
      const lineEnd = lineEndIndex === -1 ? value.length : lineEndIndex
      const currentLine = value.slice(lineStart, lineEnd)
      const caretOffsetInLine = start - lineStart

      const listContinuation = computeListContinuation(currentLine, caretOffsetInLine)
      if (!listContinuation) return

      event.preventDefault()
      if (listContinuation.kind === 'exit') {
        const next = `${value.slice(0, lineStart)}${value.slice(lineEnd)}`
        applyEdit(next, lineStart, lineStart)
      } else {
        const insertion = `\n${listContinuation.prefix}`
        const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`
        const nextCaret = start + insertion.length
        applyEdit(next, nextCaret, nextCaret)
      }
    }
  }

  const handleToggleTask = useCallback(
    (lineIndex: number, checked: boolean) => {
      if (!isEditable) return
      const next = toggleMarkdownTaskAtLine(value, lineIndex, checked)
      if (next !== value) {
        setValue(next)
      }
    },
    [isEditable, value, setValue]
  )

  const handleSelectHeading = useCallback(
    (heading: MarkdownHeadingItem) => {
      setActiveHeadingId(heading.id)

      // Scroll matching rendered heading into view when preview pane is mounted.
      if (mode !== 'write' && previewPaneRef.current) {
        const candidates = previewPaneRef.current.querySelectorAll<HTMLElement>(
          'h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'
        )
        for (const el of candidates) {
          if (el.id === heading.id) {
            el.scrollIntoView?.({
              behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              block: 'start'
            })
            break
          }
        }
      }

      // Move caret to heading line when editor pane is mounted.
      if (mode !== 'preview' && textareaRef.current) {
        const el = textareaRef.current
        const targetOffset = getOffsetForLine(value, heading.line)
        el.focus()
        el.setSelectionRange(targetOffset, targetOffset)
        setCursor({ line: heading.line, column: 1 })
        const totalLines = Math.max(1, stats.lines)
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
        if (maxScroll > 0) {
          el.scrollTop = Math.round(((heading.line - 1) / totalLines) * maxScroll)
        }
      }
    },
    [mode, value, stats.lines]
  )

  const scheduleScrollUnlock = useCallback(() => {
    if (scrollSyncTimerRef.current !== null) {
      window.clearTimeout(scrollSyncTimerRef.current)
    }
    scrollSyncTimerRef.current = window.setTimeout(() => {
      scrollSyncLockRef.current = null
      scrollSyncTimerRef.current = null
    }, 60)
  }, [])

  const handleEditorScroll = (): void => {
    if (slashTrigger) {
      setSlashTrigger(null)
    }
    if (!syncScroll || mode !== 'split') return
    if (scrollSyncLockRef.current === 'preview') return
    const editor = textareaRef.current
    const preview = previewPaneRef.current
    if (!editor || !preview) return

    const editorMax = editor.scrollHeight - editor.clientHeight
    const previewMax = preview.scrollHeight - preview.clientHeight
    if (editorMax <= 0 || previewMax <= 0) return

    scrollSyncLockRef.current = 'editor'
    preview.scrollTop = (editor.scrollTop / editorMax) * previewMax
    scheduleScrollUnlock()
  }

  const handlePreviewScroll = (): void => {
    const preview = previewPaneRef.current
    if (!preview) return

    // Update active outline heading based on visible scroll position.
    const headingEls = preview.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id]')
    if (headingEls.length > 0) {
      const containerTop = preview.getBoundingClientRect().top
      let currentId: string | null = null
      for (const el of headingEls) {
        if (el.getBoundingClientRect().top - containerTop <= 36) {
          currentId = el.id
        } else {
          break
        }
      }
      if (currentId) {
        setActiveHeadingId(currentId)
      }
    }

    if (!syncScroll || mode !== 'split') return
    if (scrollSyncLockRef.current === 'editor') return
    const editor = textareaRef.current
    if (!editor) return

    const previewMax = preview.scrollHeight - preview.clientHeight
    const editorMax = editor.scrollHeight - editor.clientHeight
    if (previewMax <= 0 || editorMax <= 0) return

    scrollSyncLockRef.current = 'preview'
    editor.scrollTop = (preview.scrollTop / previewMax) * editorMax
    scheduleScrollUnlock()
  }

  const renderedPreview = useMemo<ReactNode>(() => {
    if (mode === 'write') return null
    if (renderPreview) {
      return renderPreview(value)
    }
    return renderMarkdownBlocks(value, {
      highlightCode,
      renderCodeBlock,
      onToggleTask: isEditable ? handleToggleTask : undefined,
      readOnly: !isEditable,
      unstyled,
      onLinkClick,
      labels
    })
  }, [
    mode,
    renderPreview,
    value,
    highlightCode,
    renderCodeBlock,
    isEditable,
    handleToggleTask,
    unstyled,
    onLinkClick,
    labels
  ])

  const modeOptions: readonly {
    readonly id: MarkdownEditorMode
    readonly label: string
    readonly icon: ReactNode
  }[] = [
    { id: 'write', label: labels.modeWrite, icon: <PenLine size={12} aria-hidden="true" /> },
    { id: 'split', label: labels.modeSplit, icon: <Columns2 size={12} aria-hidden="true" /> },
    { id: 'preview', label: labels.modePreview, icon: <Eye size={12} aria-hidden="true" /> }
  ]

  const handleModeRadioKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void => {
    if (disabled) return
    const isRtl = resolvedDir === 'rtl'
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') {
      nextIndex = isRtl
        ? (currentIndex - 1 + modeOptions.length) % modeOptions.length
        : (currentIndex + 1) % modeOptions.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = isRtl
        ? (currentIndex + 1) % modeOptions.length
        : (currentIndex - 1 + modeOptions.length) % modeOptions.length
    } else if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % modeOptions.length
    } else if (event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + modeOptions.length) % modeOptions.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = modeOptions.length - 1
    }
    if (nextIndex === null) return
    const nextOption = modeOptions[nextIndex]
    if (!nextOption) return
    event.preventDefault()
    setMode(nextOption.id)
    modeButtonRefs.current[nextOption.id]?.focus()
  }

  return (
    <div
      {...rest}
      ref={ref}
      role={rest.role ?? 'region'}
      aria-label={rest['aria-label'] ?? labels.editorRegion}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-mode={mode}
      data-readonly={readOnly ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      data-tab-focus-mode={tabFocusMode ? '' : undefined}
      className={cx(!unstyled && 'kumi-markdown-editor', classNames?.root, className) || undefined}
    >
      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-md-toolbar', classNames?.toolbar) || undefined}
        >
          {toolbarStart || showFormattingButtons ? (
            <div
              data-slot="toolbar-actions"
              className={
                cx(!unstyled && 'kumi-md-toolbar-start', classNames?.toolbarActions) || undefined
              }
            >
              {toolbarStart}

              {showFormattingButtons ? (
                <>
                  <div className={cx(!unstyled && 'kumi-md-toolbar-group') || undefined}>
                    <IconButtonAdapter
                      label={labels.heading1}
                      icon={<Heading1 size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleHeading(1)}
                    />
                    <IconButtonAdapter
                      label={labels.heading2}
                      icon={<Heading2 size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleHeading(2)}
                    />
                    <IconButtonAdapter
                      label={labels.heading3}
                      icon={<Heading3 size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleHeading(3)}
                    />
                  </div>

                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-md-toolbar-divider') || undefined}
                  />

                  <div className={cx(!unstyled && 'kumi-md-toolbar-group') || undefined}>
                    <IconButtonAdapter
                      label={labels.bold}
                      icon={<Bold size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => wrapSelection('**', '**', labels.boldPlaceholder)}
                    />
                    <IconButtonAdapter
                      label={labels.italic}
                      icon={<Italic size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => wrapSelection('*', '*', labels.italicPlaceholder)}
                    />
                    <IconButtonAdapter
                      label={labels.strikethrough}
                      icon={<Strikethrough size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => wrapSelection('~~', '~~', labels.strikethroughPlaceholder)}
                    />
                    <IconButtonAdapter
                      label={labels.inlineCode}
                      icon={<Code size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => wrapSelection('`', '`', labels.inlineCodePlaceholder)}
                    />
                  </div>

                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-md-toolbar-divider') || undefined}
                  />

                  <div className={cx(!unstyled && 'kumi-md-toolbar-group') || undefined}>
                    <IconButtonAdapter
                      label={labels.codeBlock}
                      icon={<SquareCode size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={insertCodeBlock}
                    />
                    <IconButtonAdapter
                      label={labels.blockquote}
                      icon={<Quote size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleLinePrefix('> ')}
                    />
                    <IconButtonAdapter
                      label={labels.bulletList}
                      icon={<List size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleLinePrefix('- ')}
                    />
                    <IconButtonAdapter
                      label={labels.orderedList}
                      icon={<ListOrdered size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={toggleOrderedList}
                    />
                    <IconButtonAdapter
                      label={labels.checklist}
                      icon={<ListChecks size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => toggleLinePrefix('- [ ] ')}
                    />
                  </div>

                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-md-toolbar-divider') || undefined}
                  />

                  <div className={cx(!unstyled && 'kumi-md-toolbar-group') || undefined}>
                    <IconButtonAdapter
                      label={labels.link}
                      icon={<Link2 size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={insertLink}
                    />
                    <IconButtonAdapter
                      label={labels.table}
                      icon={<Table2 size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => insertBlockSnippet(labels.tableSnippet)}
                    />
                    <IconButtonAdapter
                      label={labels.divider}
                      icon={<Minus size={14} aria-hidden="true" />}
                      disabled={!canFormat}
                      unstyled={unstyled}
                      onMouseDown={preventToolbarMouseDown}
                      onClick={() => insertBlockSnippet('---')}
                    />
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          <div className={cx(!unstyled && 'kumi-md-toolbar-end') || undefined}>
            {showOutlineToggle ? (
              <IconButtonAdapter
                label={labels.toggleOutline}
                icon={<ListTree size={14} aria-hidden="true" />}
                active={showOutline}
                aria-pressed={showOutline}
                disabled={disabled}
                unstyled={unstyled}
                onClick={() => setShowOutline(!showOutline)}
              />
            ) : null}

            <div
              role="radiogroup"
              aria-label={labels.modeGroupLabel}
              data-slot="mode-switch"
              className={
                cx(!unstyled && 'kumi-md-mode-switch', classNames?.modeSwitch) || undefined
              }
            >
              {modeOptions.map((option, index) => {
                const isActive = mode === option.id
                return (
                  <button
                    key={option.id}
                    ref={(el) => {
                      modeButtonRefs.current[option.id] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    tabIndex={isActive ? 0 : -1}
                    disabled={disabled}
                    data-active={isActive ? '' : undefined}
                    onClick={() => setMode(option.id)}
                    onKeyDown={(event) => handleModeRadioKeyDown(event, index)}
                    className={cx(!unstyled && 'kumi-md-mode-btn') || undefined}
                  >
                    {option.icon}
                    <span>{option.label}</span>
                  </button>
                )
              })}
            </div>

            {toolbarEnd}
          </div>
        </div>
      ) : null}

      <div
        data-slot="body"
        className={cx(!unstyled && 'kumi-md-body', classNames?.body) || undefined}
      >
        {showOutline ? (
          <OutlinePanel
            headings={headings}
            activeHeadingId={resolvedActiveHeadingId}
            onSelectHeading={handleSelectHeading}
            labels={labels}
            unstyled={unstyled}
            className={classNames?.outline}
          />
        ) : null}

        {mode !== 'preview' ? (
          <div
            ref={editorPaneRef}
            data-slot="editor-pane"
            data-split={mode === 'split' ? '' : undefined}
            className={cx(!unstyled && 'kumi-md-editor-pane', classNames?.editorPane) || undefined}
          >
            <textarea
              ref={textareaRef}
              value={value}
              onChange={handleTextareaChange}
              onKeyDown={handleTextareaKeyDown}
              onSelect={handleTextareaSelect}
              onClick={handleTextareaSelect}
              onMouseDown={() => {
                tabFocusEscapeRef.current = false
              }}
              onScroll={handleEditorScroll}
              onCompositionStart={() => {
                isComposingRef.current = true
              }}
              onCompositionEnd={(event) => {
                isComposingRef.current = false
                const target = event.currentTarget
                const caret = target.selectionStart ?? target.value.length
                updateCursorFromOffset(target.value, caret)
                if (enableSlashMenu && isEditable) {
                  const detected = detectSlashTrigger(target.value, caret)
                  setSlashTrigger(detected)
                  setSlashActiveIndex(0)
                  if (detected) {
                    updateSlashPopupPosition(target, detected.startIndex)
                  }
                }
              }}
              onBlur={() => {
                tabFocusEscapeRef.current = false
                setSlashTrigger(null)
              }}
              readOnly={readOnly}
              disabled={disabled}
              spellCheck={spellCheck}
              placeholder={placeholder ?? labels.placeholder}
              aria-label={labels.editorInputLabel}
              data-slot="textarea"
              data-tab-focus-mode={tabFocusMode ? '' : undefined}
              role={slashMenuOpen ? 'combobox' : undefined}
              aria-haspopup={slashMenuOpen ? 'listbox' : undefined}
              aria-expanded={slashMenuOpen ? true : undefined}
              aria-autocomplete={slashMenuOpen ? 'list' : undefined}
              aria-controls={slashMenuOpen ? slashListboxId : undefined}
              aria-activedescendant={activeSlashOptionId}
              className={cx(!unstyled && 'kumi-md-textarea', classNames?.textarea) || undefined}
            />

            <SlashMenu
              open={slashMenuOpen}
              commands={filteredSlashCommands}
              activeIndex={clampedSlashActiveIndex}
              onActiveIndexChange={setSlashActiveIndex}
              onSelect={handleSelectSlashCommand}
              listboxId={slashListboxId}
              position={slashPosition}
              ariaLabel={labels.slashMenuLabel}
              emptyLabel={labels.slashMenuEmpty}
              unstyled={unstyled}
              className={classNames?.slashMenu}
            />
          </div>
        ) : null}

        {mode !== 'write' ? (
          <div
            ref={previewPaneRef}
            role="region"
            aria-label={labels.previewRegionLabel}
            data-slot="preview-pane"
            onScroll={handlePreviewScroll}
            className={
              cx(!unstyled && 'kumi-md-preview-pane', classNames?.previewPane) || undefined
            }
          >
            {renderPreview ? (
              <div
                data-slot="preview-content"
                className={
                  cx(!unstyled && 'kumi-md-preview-custom', classNames?.previewContent) || undefined
                }
              >
                {renderedPreview}
              </div>
            ) : (
              <div
                data-slot="preview-content"
                className={
                  cx(!unstyled && 'kumi-md-prose', classNames?.previewContent) || undefined
                }
              >
                {renderedPreview}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {statusBar ? (
        <div
          data-slot="status-bar"
          className={cx(!unstyled && 'kumi-md-statusbar', classNames?.statusBar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-md-statusbar-group') || undefined}>
            <span>{labels.wordCount(stats.words)}</span>
            <span
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-md-statusbar-sep') || undefined}
            >
              ·
            </span>
            <span>{labels.charCount(stats.chars)}</span>
            <span
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-md-statusbar-sep') || undefined}
            >
              ·
            </span>
            <span>{labels.readingTime(stats.readingTimeMinutes)}</span>
          </div>

          <div className={cx(!unstyled && 'kumi-md-statusbar-group') || undefined}>
            {mode !== 'preview' ? (
              <span>{labels.cursorPosition(cursor.line, cursor.column)}</span>
            ) : null}
            {mode !== 'preview' && isEditable && enableSlashMenu ? (
              <>
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-md-statusbar-sep') || undefined}
                >
                  ·
                </span>
                <span className={cx(!unstyled && 'kumi-md-statusbar-hint') || undefined}>
                  {labels.slashHint}
                </span>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function preventToolbarMouseDown(event: ReactMouseEvent<HTMLButtonElement>): void {
  event.preventDefault()
}

function computeCursorPosition(text: string, offset: number): CursorPosition {
  const safeOffset = clamp(offset, 0, text.length)
  let line = 1
  let lastNewline = -1
  for (let i = 0; i < safeOffset; i += 1) {
    if (text[i] === '\n') {
      line += 1
      lastNewline = i
    }
  }
  return { line, column: safeOffset - lastNewline }
}

function getOffsetForLine(text: string, targetLine: number): number {
  if (targetLine <= 1) return 0
  let line = 1
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1
      if (line === targetLine) {
        return i + 1
      }
    }
  }
  return text.length
}

function expandToFullLines(
  text: string,
  start: number,
  end: number
): { readonly blockStart: number; readonly blockEnd: number } {
  const blockStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const effectiveEnd = end > start && text[end - 1] === '\n' ? end - 1 : end
  const nextNewline = text.indexOf('\n', effectiveEnd)
  const blockEnd = nextNewline === -1 ? text.length : nextNewline
  return { blockStart, blockEnd }
}

function computeListContinuation(
  line: string,
  caretOffsetInLine: number
): { readonly kind: 'continue'; readonly prefix: string } | { readonly kind: 'exit' } | null {
  const taskMatch = line.match(TASK_LINE_RE)
  if (taskMatch) {
    const indent = taskMatch[1] ?? ''
    const bullet = taskMatch[2] ?? '-'
    const itemText = taskMatch[4] ?? ''
    const markerLen = indent.length + bullet.length + 5 // "- [ ]"
    if (caretOffsetInLine < markerLen) return null
    if (itemText.trim().length === 0 && caretOffsetInLine === line.length) {
      return { kind: 'exit' }
    }
    return { kind: 'continue', prefix: `${indent}${bullet} [ ] ` }
  }

  const unorderedMatch = line.match(UNORDERED_LINE_RE)
  if (unorderedMatch) {
    const indent = unorderedMatch[1] ?? ''
    const bullet = unorderedMatch[2] ?? '-'
    const itemText = unorderedMatch[3] ?? ''
    const markerLen = indent.length + bullet.length + 1
    if (caretOffsetInLine < markerLen) return null
    if (itemText.trim().length === 0 && caretOffsetInLine === line.length) {
      return { kind: 'exit' }
    }
    return { kind: 'continue', prefix: `${indent}${bullet} ` }
  }

  const orderedMatch = line.match(ORDERED_LINE_RE)
  if (orderedMatch) {
    const indent = orderedMatch[1] ?? ''
    const numStr = orderedMatch[2] ?? '1'
    const itemText = orderedMatch[3] ?? ''
    const markerLen = indent.length + numStr.length + 2
    if (caretOffsetInLine < markerLen) return null
    if (itemText.trim().length === 0 && caretOffsetInLine === line.length) {
      return { kind: 'exit' }
    }
    const nextNum = (Number.parseInt(numStr, 10) || 1) + 1
    return { kind: 'continue', prefix: `${indent}${nextNum}. ` }
  }

  return null
}

function isModifierKey(key: string): boolean {
  return key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta'
}

function getOrCreateCaretMirror(mirrorRef: RefObject<CaretMirrorNodes | null>): CaretMirrorNodes {
  if (mirrorRef.current) {
    return mirrorRef.current
  }
  const mirror = document.createElement('div')
  mirror.setAttribute('aria-hidden', 'true')
  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.pointerEvents = 'none'
  mirror.style.top = '0'
  mirror.style.left = '-9999px'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.wordWrap = 'break-word'
  mirror.style.boxSizing = 'border-box'
  const textNode = document.createTextNode('')
  const marker = document.createElement('span')
  mirror.append(textNode, marker)
  const nodes: CaretMirrorNodes = { mirror, textNode, marker }
  mirrorRef.current = nodes
  return nodes
}

function estimateTextareaCaretPosition(
  textarea: HTMLTextAreaElement,
  index: number,
  mirrorRef: RefObject<CaretMirrorNodes | null>
): { readonly top: number; readonly left: number; readonly lineTop: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 44, left: 24, lineTop: 20 }
  }

  const computed = window.getComputedStyle(textarea)
  const effectiveDirection =
    computed.direction === 'rtl' || computed.direction === 'ltr'
      ? computed.direction
      : textarea.closest('[dir]')?.getAttribute('dir')?.toLowerCase() === 'rtl'
        ? 'rtl'
        : computed.direction
  const isRtl = effectiveDirection === 'rtl'
  const lineHeight = Number.parseFloat(computed.lineHeight) || 22
  const paddingTop = Number.parseFloat(computed.paddingTop) || 20
  const paddingLeft = Number.parseFloat(computed.paddingLeft) || 24
  const paddingRight = Number.parseFloat(computed.paddingRight) || 24

  if (textarea.clientWidth <= 0) {
    const pos = computeCursorPosition(textarea.value, index)
    const lineTop = paddingTop + (pos.line - 1) * lineHeight - textarea.scrollTop
    return {
      top: lineTop + lineHeight + 4,
      left: paddingLeft + (pos.column - 1) * 7.8 - textarea.scrollLeft,
      lineTop
    }
  }

  const { mirror, textNode, marker } = getOrCreateCaretMirror(mirrorRef)
  mirror.style.direction = effectiveDirection
  mirror.style.width = `${textarea.clientWidth}px`
  mirror.style.font = computed.font
  mirror.style.fontFamily = computed.fontFamily
  mirror.style.fontSize = computed.fontSize
  mirror.style.lineHeight = computed.lineHeight
  mirror.style.letterSpacing = computed.letterSpacing
  mirror.style.paddingTop = computed.paddingTop
  mirror.style.paddingRight = computed.paddingRight
  mirror.style.paddingBottom = computed.paddingBottom
  mirror.style.paddingLeft = computed.paddingLeft
  mirror.style.tabSize = computed.tabSize

  const beforeText = textarea.value.slice(0, index)
  textNode.data = beforeText
  marker.textContent = '/'

  let markerTop = 0
  let markerLeft = 0
  if (!mirror.isConnected) {
    document.body.appendChild(mirror)
  }
  try {
    markerTop = marker.offsetTop
    markerLeft = marker.offsetLeft
  } finally {
    textNode.data = ''
    marker.textContent = ''
  }

  if (markerTop === 0 && markerLeft === 0 && beforeText.length > 0) {
    const pos = computeCursorPosition(textarea.value, index)
    const lineTop = paddingTop + (pos.line - 1) * lineHeight - textarea.scrollTop
    const estimatedOffset = (pos.column - 1) * 7.8
    const fallbackLeft = isRtl
      ? Math.max(paddingLeft, textarea.clientWidth - paddingRight - estimatedOffset)
      : paddingLeft + estimatedOffset
    return {
      top: lineTop + lineHeight + 4,
      left: fallbackLeft - textarea.scrollLeft,
      lineTop
    }
  }

  const lineTop = markerTop - textarea.scrollTop
  return {
    top: lineTop + lineHeight + 6,
    left: markerLeft - textarea.scrollLeft,
    lineTop
  }
}
