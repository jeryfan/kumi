'use client'
// Dual-form auto-resizing IME-safe prompt composer with compact pill adaptation, quote preview bar, + action menu, voice states, / slash commands, @ mentions, attachments, OS drag-drop, and Send/Stop control for @jeryfan/kumi/ai.
import {
  ArrowUp,
  AtSign,
  Check,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Slash,
  Square,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  DropdownMenuAdapter,
  IconButtonAdapter,
  PortalAdapter,
  SelectAdapter,
  TooltipAdapter,
  useIsomorphicLayoutEffect,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import { formatAttachmentBytes, resolveAttachmentThumbnailUrl } from './attachmentUtils.js'
import { renderFileCategoryIcon } from './MessageContentBlocks.js'
import {
  DEFAULT_AI_LABELS,
  type AgentAttachment,
  type PromptComposerProps,
  type PromptMentionItem,
  type PromptPlusMenuItem,
  type PromptSlashCommand
} from './types.js'
import { sanitizePreviewUrl } from './urlSafety.js'

const EMPTY_ATTACHMENTS: readonly AgentAttachment[] = []
const EMPTY_SLASH_COMMANDS: readonly PromptSlashCommand[] = []
const EMPTY_MENTIONS: readonly PromptMentionItem[] = []
const EMPTY_PLUS_ITEMS: readonly PromptPlusMenuItem[] = []
const DEFAULT_MAX_HEIGHT = 180
const DEFAULT_COMPACT_BREAKPOINT = 460
const SUGGESTIONS_GAP = 8
const SUGGESTIONS_VIEWPORT_MARGIN = 8
const SUGGESTIONS_MAX_HEIGHT = 264
const SUGGESTIONS_MIN_FLIP_SPACE = 140

interface ActiveSuggestionTrigger {
  readonly kind: 'slash' | 'mention'
  readonly startIndex: number
  readonly endIndex: number
  readonly query: string
  readonly insertedLeadingSpace?: boolean
}

type SuggestionOption =
  | { readonly kind: 'slash'; readonly item: PromptSlashCommand }
  | { readonly kind: 'mention'; readonly item: PromptMentionItem }

interface SuggestionsAnchorRect {
  readonly left: number
  readonly width: number
  readonly maxHeight: number
  readonly placement: 'top' | 'bottom'
  readonly top?: number
  readonly bottom?: number
  readonly mirroredTheme?: 'dark' | 'light'
}

export function PromptComposer({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  onSubmit,
  streaming = false,
  onStop,
  disabled = false,
  placeholder,
  maxHeight = DEFAULT_MAX_HEIGHT,
  layout = 'expanded',
  compactBreakpoint = DEFAULT_COMPACT_BREAKPOINT,
  expanded: controlledExpanded,
  defaultExpanded = false,
  onExpandedChange,
  replyingTo = null,
  onCancelReply,
  plusMenuItems = EMPTY_PLUS_ITEMS,
  voiceState = 'idle',
  voiceDuration,
  onVoiceToggle,
  onVoiceCancel,
  attachments = EMPTY_ATTACHMENTS,
  onAttachFiles,
  onRemoveAttachment,
  slashCommands = EMPTY_SLASH_COMMANDS,
  onSelectSlashCommand,
  mentions = EMPTY_MENTIONS,
  onSelectMention,
  modelOptions,
  modelValue,
  defaultModelValue,
  onModelChange,
  modelLabel,
  accept,
  multiple = true,
  leadingSlot,
  trailingSlot,
  toolbarStart,
  toolbarEnd,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ref,
  ...rest
}: PromptComposerProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const rawListboxId = useId()
  const listboxId = sanitizeDomId('kumi-ai-listbox', rawListboxId)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const [uncontrolledModel, setUncontrolledModel] = useState(
    () => defaultModelValue ?? modelOptions?.[0]?.value ?? ''
  )
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(defaultExpanded)
  const [containerNarrow, setContainerNarrow] = useState(false)
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [trigger, setTrigger] = useState<ActiveSuggestionTrigger | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [anchorRect, setAnchorRect] = useState<SuggestionsAnchorRect | null>(null)
  const [listOverflow, setListOverflow] = useState<{
    readonly top: boolean
    readonly bottom: boolean
  }>({ top: false, bottom: false })

  const rootElRef = useRef<HTMLDivElement | null>(null)
  const suggestionsRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const isComposingRef = useRef(false)
  const focusFrameRef = useRef<number | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs(ref, rootElRef), [ref])

  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue
  const resolvedModelValue =
    modelValue !== undefined ? modelValue : uncontrolledModel || (modelOptions?.[0]?.value ?? '')

  // Track container width for 'auto' compact ↔ expanded responsiveness.
  useEffect(() => {
    if (layout !== 'auto') {
      setContainerNarrow(false)
      return
    }
    const el = rootElRef.current
    if (!el) return
    const updateWidth = (width: number): void => {
      if (width > 0) {
        setContainerNarrow(width <= compactBreakpoint)
      }
    }
    updateWidth(el.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.getBoundingClientRect().width
      updateWidth(nextWidth)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [layout, compactBreakpoint])

  const isCompactCapable = layout === 'compact' || (layout === 'auto' && containerNarrow)
  const hasExpansionContent =
    value.length > 0 || attachments.length > 0 || Boolean(replyingTo) || voiceState !== 'idle'
  const isExpanded = !isCompactCapable
    ? true
    : controlledExpanded !== undefined
      ? controlledExpanded
      : uncontrolledExpanded || hasExpansionContent
  const isCompactPill = isCompactCapable && !isExpanded

  const setExpandedState = useCallback(
    (next: boolean) => {
      if (!isCompactCapable) return
      if (controlledExpanded === undefined) {
        setUncontrolledExpanded(next)
      }
      if (next !== isExpanded) {
        onExpandedChange?.(next)
      }
    },
    [isCompactCapable, controlledExpanded, isExpanded, onExpandedChange]
  )

  const handleModelChange = useCallback(
    (next: string) => {
      if (disabled) return
      if (modelValue === undefined) {
        setUncontrolledModel(next)
      }
      onModelChange?.(next)
    },
    [disabled, modelValue, onModelChange]
  )

  useEffect(
    () => () => {
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current)
      }
    },
    []
  )

  const setValue = useCallback(
    (next: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
    },
    [controlledValue, onValueChange]
  )

  const focusTextareaAt = useCallback((caret: number) => {
    const el = textareaRef.current
    if (!el) return
    if (focusFrameRef.current !== null) {
      window.cancelAnimationFrame(focusFrameRef.current)
    }
    focusFrameRef.current = window.requestAnimationFrame(() => {
      focusFrameRef.current = null
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }, [])

  // Auto-resize textarea height cleanly up to maxHeight without losing scrollTop or leaving stale overflow.
  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    if (isCompactPill) {
      el.style.height = '24px'
      el.style.overflowY = 'hidden'
      return
    }
    const prevScrollTop = el.scrollTop
    el.style.height = 'auto'
    const scrollH = el.scrollHeight
    const nextHeight = Math.min(scrollH, maxHeight)
    el.style.height = `${Math.max(24, nextHeight)}px`
    const exceedsMax = scrollH > maxHeight
    el.style.overflowY = exceedsMax ? 'auto' : 'hidden'
    if (exceedsMax) {
      el.scrollTop = prevScrollTop
    }
  }, [maxHeight, isCompactPill])

  useIsomorphicLayoutEffect(() => {
    syncTextareaHeight()
  }, [value, isCompactPill, syncTextareaHeight])

  // Recompute textarea height when horizontal width changes (e.g., split-pane resize).
  useEffect(() => {
    const el = textareaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth
      if (Math.abs(nextWidth - lastWidth) >= 0.5) {
        lastWidth = nextWidth
        syncTextareaHeight()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncTextareaHeight])

  // Guarantee OS drag-drop overlay never sticks if drop happens outside the composer.
  useEffect(() => {
    if (!dropActive) return
    const resetDrop = (): void => setDropActive(false)
    window.addEventListener('drop', resetDrop)
    window.addEventListener('dragend', resetDrop)
    return () => {
      window.removeEventListener('drop', resetDrop)
      window.removeEventListener('dragend', resetDrop)
    }
  }, [dropActive])

  const hasSlash = slashCommands.length > 0
  const hasMentions = mentions.length > 0
  const hasAnySuggestions = hasSlash || hasMentions

  // Validate active trigger against current value so external controlled resets never leave stale offsets.
  const validTrigger = useMemo<ActiveSuggestionTrigger | null>(() => {
    if (!trigger || disabled) return null
    const expectedPrefix = trigger.kind === 'slash' ? '/' : '@'
    if (
      trigger.startIndex < 0 ||
      trigger.endIndex > value.length ||
      value[trigger.startIndex] !== expectedPrefix ||
      value.slice(trigger.startIndex + 1, trigger.endIndex) !== trigger.query
    ) {
      return null
    }
    return trigger
  }, [trigger, disabled, value])

  useEffect(() => {
    if (trigger && !validTrigger) {
      setTrigger(null)
    }
  }, [trigger, validTrigger])

  const suggestionOptions = useMemo<readonly SuggestionOption[]>(() => {
    if (!validTrigger) return []
    const q = validTrigger.query.trim().toLowerCase()
    if (validTrigger.kind === 'slash') {
      return slashCommands
        .filter((cmd) => {
          if (!q) return true
          return `${cmd.command} ${cmd.label} ${cmd.description ?? ''}`.toLowerCase().includes(q)
        })
        .map((item) => ({ kind: 'slash' as const, item }))
    }
    return mentions
      .filter((item) => {
        if (!q) return true
        return `${item.label} ${item.subtitle ?? ''} ${item.kind ?? ''}`.toLowerCase().includes(q)
      })
      .map((item) => ({ kind: 'mention' as const, item }))
  }, [validTrigger, slashCommands, mentions])

  const suggestionsOpen = Boolean(validTrigger)
  const clampedActiveIndex =
    suggestionOptions.length > 0 ? Math.min(activeIndex, suggestionOptions.length - 1) : -1
  const activeOptionId =
    suggestionsOpen && clampedActiveIndex >= 0
      ? `${listboxId}-opt-${clampedActiveIndex}`
      : undefined

  useEffect(() => {
    if (!suggestionsOpen || clampedActiveIndex < 0) return
    const el = listRef.current?.querySelector<HTMLElement>('[data-active]')
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [suggestionsOpen, clampedActiveIndex])

  const applySuggestion = useCallback(
    (option: SuggestionOption) => {
      const currentTrigger = validTrigger
      const replacement =
        option.kind === 'slash'
          ? (option.item.insertText ?? `/${option.item.command} `)
          : (option.item.insertText ?? `@${option.item.label} `)

      if (currentTrigger) {
        const before = value.slice(0, currentTrigger.startIndex)
        const after = value.slice(currentTrigger.endIndex)
        const nextVal = `${before}${replacement}${after}`
        setValue(nextVal)
        focusTextareaAt(before.length + replacement.length)
      } else {
        const spacer = value.length > 0 && !/\s$/.test(value) ? ' ' : ''
        setValue(`${value}${spacer}${replacement}`)
      }

      setTrigger(null)
      setActiveIndex(0)
      if (option.kind === 'slash') {
        onSelectSlashCommand?.(option.item)
      } else {
        onSelectMention?.(option.item)
      }
    },
    [validTrigger, value, setValue, focusTextareaAt, onSelectSlashCommand, onSelectMention]
  )

  const openTriggerMenuFromButton = useCallback(
    (kind: 'slash' | 'mention') => {
      if (disabled) return
      const prefixChar = kind === 'slash' ? '/' : '@'

      // Toggle off cleanly or swap prefix in-place when an empty trigger is already active.
      if (validTrigger && validTrigger.query === '') {
        if (validTrigger.kind === kind) {
          const removeStart = Math.max(
            0,
            validTrigger.startIndex - (validTrigger.insertedLeadingSpace ? 1 : 0)
          )
          const nextVal = `${value.slice(0, removeStart)}${value.slice(validTrigger.endIndex)}`
          setValue(nextVal)
          setTrigger(null)
          focusTextareaAt(removeStart)
          return
        }
        const nextVal = `${value.slice(0, validTrigger.startIndex)}${prefixChar}${value.slice(validTrigger.endIndex)}`
        setValue(nextVal)
        setTrigger({ ...validTrigger, kind })
        setActiveIndex(0)
        focusTextareaAt(validTrigger.endIndex)
        return
      }

      if (validTrigger?.kind === kind) {
        setTrigger(null)
        return
      }

      const el = textareaRef.current
      const isFocused =
        typeof document !== 'undefined' && el !== null && document.activeElement === el
      const caret = isFocused ? (el.selectionStart ?? value.length) : value.length
      const selectionEnd = isFocused ? (el.selectionEnd ?? caret) : caret
      const before = value.slice(0, caret)
      const after = value.slice(selectionEnd)
      const needsSpace = before.length > 0 && !/\s$/.test(before)
      const inserted = `${needsSpace ? ' ' : ''}${prefixChar}`
      const nextVal = `${before}${inserted}${after}`
      const startIndex = before.length + (needsSpace ? 1 : 0)
      const endIndex = startIndex + 1

      setValue(nextVal)
      setTrigger({
        kind,
        startIndex,
        endIndex,
        query: '',
        insertedLeadingSpace: needsSpace
      })
      setActiveIndex(0)
      focusTextareaAt(endIndex)
    },
    [disabled, validTrigger, value, setValue, focusTextareaAt]
  )

  const canSubmit = !disabled && !streaming && (value.trim().length > 0 || attachments.length > 0)

  const triggerSubmit = useCallback(() => {
    if (!canSubmit) return
    setTrigger(null)
    const trimmed = value.trim()
    onSubmit?.(trimmed, attachments)
    if (controlledValue === undefined) {
      setUncontrolledValue('')
      onValueChange?.('')
    }
  }, [canSubmit, value, attachments, onSubmit, controlledValue, onValueChange])

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const next = event.target.value
    const caret = event.target.selectionStart ?? next.length
    setValue(next)
    if (isCompactCapable && !isExpanded && next.length > 0) {
      setExpandedState(true)
    }

    if (!hasAnySuggestions || isComposingRef.current) {
      if (trigger) setTrigger(null)
      return
    }
    const nativeEvt = event.nativeEvent
    if (
      typeof InputEvent !== 'undefined' &&
      nativeEvt instanceof InputEvent &&
      nativeEvt.inputType === 'insertFromPaste'
    ) {
      setTrigger(null)
      return
    }

    const detected = detectSuggestionTrigger(next, caret, hasSlash, hasMentions)
    setTrigger(detected)
    setActiveIndex(0)
  }

  const handleTextareaSelect = (): void => {
    if (!validTrigger || !hasAnySuggestions || isComposingRef.current) return
    const el = textareaRef.current
    if (!el) return
    const caret = el.selectionStart ?? el.value.length
    if (caret !== el.selectionEnd) {
      setTrigger(null)
      return
    }
    const detected = detectSuggestionTrigger(el.value, caret, hasSlash, hasMentions)
    if (
      !detected ||
      detected.kind !== validTrigger.kind ||
      detected.startIndex !== validTrigger.startIndex
    ) {
      setTrigger(detected)
      setActiveIndex(0)
    }
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
      return
    }

    if (suggestionsOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (suggestionOptions.length > 0) {
          setActiveIndex((prev) => (prev + 1) % suggestionOptions.length)
        }
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (suggestionOptions.length > 0) {
          setActiveIndex((prev) => (prev - 1 + suggestionOptions.length) % suggestionOptions.length)
        }
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setTrigger(null)
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey && !event.altKey) || event.key === 'Tab') {
        const picked = clampedActiveIndex >= 0 ? suggestionOptions[clampedActiveIndex] : undefined
        if (picked) {
          event.preventDefault()
          applySuggestion(picked)
          return
        }
        if (event.key === 'Tab') {
          setTrigger(null)
        }
      }
    }

    if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      triggerSubmit()
    }
  }

  const canDropFiles = Boolean(onAttachFiles && !disabled)

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    if (disabled) return
    const selected = multiple ? files : files.slice(0, 1)
    if (selected.length > 0) {
      onAttachFiles?.(selected)
    }
  }

  const handlePaste = (event: ReactClipboardEvent<HTMLTextAreaElement>): void => {
    if (!canDropFiles) return
    const clipboardData = event.clipboardData
    if (!clipboardData) return
    const files = extractClipboardFiles(clipboardData)
    if (files.length === 0) return
    const plainText =
      typeof clipboardData.getData === 'function' ? clipboardData.getData('text/plain') : ''
    if (plainText.length > 0) return
    event.preventDefault()
    onAttachFiles?.(multiple ? files : files.slice(0, 1))
  }

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragEnter?.(event)
    if (!canDropFiles) return
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    setDropActive(true)
  }

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragOver?.(event)
    if (!canDropFiles) return
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragLeave?.(event)
    if (!dropActive) return
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return
    }
    setDropActive(false)
  }

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDrop?.(event)
    if (!canDropFiles || !hasFileTransfer(event)) {
      setDropActive(false)
      return
    }
    event.preventDefault()
    setDropActive(false)
    const files = Array.from(event.dataTransfer.files)
    const selected = multiple ? files : files.slice(0, 1)
    if (selected.length > 0) {
      onAttachFiles?.(selected)
    }
  }

  const showDropOverlay = dropActive && canDropFiles
  const hasVisibleListbox = suggestionsOpen && suggestionOptions.length > 0

  const updateSuggestionsAnchor = useCallback(() => {
    const el = rootElRef.current
    if (!el || typeof window === 'undefined') return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth || 1024
    const vh = window.innerHeight || 768
    const maxViewportWidth = Math.max(0, vw - SUGGESTIONS_VIEWPORT_MARGIN * 2)
    const desiredWidth = rect.width > 0 ? rect.width : 280
    const width = maxViewportWidth > 0 ? Math.min(desiredWidth, maxViewportWidth) : desiredWidth
    const maxLeft = Math.max(SUGGESTIONS_VIEWPORT_MARGIN, vw - width - SUGGESTIONS_VIEWPORT_MARGIN)
    const preferredLeft = resolvedDir === 'rtl' ? rect.right - width : rect.left
    const left = clamp(preferredLeft, SUGGESTIONS_VIEWPORT_MARGIN, maxLeft)

    const spaceAbove = Math.max(0, rect.top - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_MARGIN)
    const spaceBelow = Math.max(0, vh - rect.bottom - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_MARGIN)
    const preferredMaxHeight = Math.min(
      SUGGESTIONS_MAX_HEIGHT,
      Math.max(120, Math.floor(vh * 0.45))
    )
    const minHeight = Math.min(80, Math.max(0, vh - SUGGESTIONS_VIEWPORT_MARGIN * 2))
    const placeBelow = spaceAbove < SUGGESTIONS_MIN_FLIP_SPACE && spaceBelow > spaceAbove

    const rootThemeScope = el.closest('[data-theme], .dark')
    const portalThemeScope =
      suggestionsRef.current?.parentElement?.closest('[data-theme], .dark') ?? null
    const mirroredTheme =
      rootThemeScope && rootThemeScope !== portalThemeScope
        ? resolveElementTheme(rootThemeScope)
        : undefined

    let nextAnchor: SuggestionsAnchorRect
    if (placeBelow) {
      const maxTop = Math.max(
        SUGGESTIONS_VIEWPORT_MARGIN,
        vh - SUGGESTIONS_VIEWPORT_MARGIN - minHeight
      )
      const top = clamp(rect.bottom + SUGGESTIONS_GAP, SUGGESTIONS_VIEWPORT_MARGIN, maxTop)
      const availableBelow = Math.max(minHeight, vh - top - SUGGESTIONS_VIEWPORT_MARGIN)
      nextAnchor = {
        left,
        width,
        placement: 'bottom',
        top,
        maxHeight: Math.min(preferredMaxHeight, availableBelow),
        mirroredTheme
      }
    } else {
      const maxBottom = Math.max(
        SUGGESTIONS_VIEWPORT_MARGIN,
        vh - SUGGESTIONS_VIEWPORT_MARGIN - minHeight
      )
      const bottom = clamp(vh - rect.top + SUGGESTIONS_GAP, SUGGESTIONS_VIEWPORT_MARGIN, maxBottom)
      const availableAbove = Math.max(minHeight, vh - bottom - SUGGESTIONS_VIEWPORT_MARGIN)
      nextAnchor = {
        left,
        width,
        placement: 'top',
        bottom,
        maxHeight: Math.min(preferredMaxHeight, availableAbove),
        mirroredTheme
      }
    }

    setAnchorRect((prev) =>
      prev &&
      prev.left === nextAnchor.left &&
      prev.width === nextAnchor.width &&
      prev.placement === nextAnchor.placement &&
      prev.top === nextAnchor.top &&
      prev.bottom === nextAnchor.bottom &&
      prev.maxHeight === nextAnchor.maxHeight &&
      prev.mirroredTheme === nextAnchor.mirroredTheme
        ? prev
        : nextAnchor
    )
  }, [resolvedDir])

  const syncListOverflow = useCallback(() => {
    const el = listRef.current
    if (!el) {
      setListOverflow((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev))
      return
    }
    const hasOverflow = el.scrollHeight - el.clientHeight > 2
    const nextTop = hasOverflow && el.scrollTop > 2
    const nextBottom = hasOverflow && el.scrollTop + el.clientHeight < el.scrollHeight - 2
    setListOverflow((prev) =>
      prev.top === nextTop && prev.bottom === nextBottom
        ? prev
        : { top: nextTop, bottom: nextBottom }
    )
  }, [])

  useIsomorphicLayoutEffect(() => {
    if (!suggestionsOpen) {
      setAnchorRect(null)
      setListOverflow((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev))
      return
    }
    updateSuggestionsAnchor()
    syncListOverflow()

    const onResize = (): void => {
      updateSuggestionsAnchor()
      syncListOverflow()
    }
    const onScroll = (event: Event): void => {
      if (event.target instanceof Node && suggestionsRef.current?.contains(event.target)) {
        return
      }
      updateSuggestionsAnchor()
    }

    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    const rootEl = rootElRef.current
    const listEl = listRef.current
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateSuggestionsAnchor()
            syncListOverflow()
          })
        : null
    if (observer) {
      if (rootEl) observer.observe(rootEl)
      if (listEl) observer.observe(listEl)
    }
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
      observer?.disconnect()
    }
  }, [suggestionsOpen, value, suggestionOptions.length, updateSuggestionsAnchor, syncListOverflow])

  useIsomorphicLayoutEffect(() => {
    if (suggestionsOpen) {
      syncListOverflow()
    }
  }, [suggestionsOpen, anchorRect?.maxHeight, suggestionOptions.length, syncListOverflow])

  const suggestionsStyle: CSSProperties = anchorRect
    ? {
        position: 'fixed',
        left: anchorRect.left,
        width: anchorRect.width,
        maxHeight: anchorRect.maxHeight,
        ...(anchorRect.placement === 'bottom'
          ? { top: anchorRect.top }
          : { bottom: anchorRect.bottom })
      }
    : {
        position: 'fixed'
      }

  const hasPlusMenu = plusMenuItems.length > 0
  const adapterPlusMenuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    if (!hasPlusMenu) return []
    const items: AdapterMenuItem[] = []
    if (onAttachFiles) {
      items.push({
        id: '__kumi_composer_attach',
        label: labels.attachFiles,
        icon: <Paperclip size={13.5} aria-hidden="true" />,
        disabled,
        onSelect: () => {
          if (!disabled) fileInputRef.current?.click()
        }
      })
      items.push({ type: 'separator', id: '__kumi_composer_plus_sep' })
    }
    for (const item of plusMenuItems) {
      items.push({
        id: item.id,
        label: item.label,
        icon: item.icon,
        shortcut: item.description,
        disabled: disabled || item.disabled,
        onSelect: () => {
          if (!disabled && !item.disabled) item.onSelect()
        }
      })
    }
    return items
  }, [hasPlusMenu, onAttachFiles, labels.attachFiles, disabled, plusMenuItems])

  const plusOrAttachControl: ReactNode = hasPlusMenu ? (
    <DropdownMenuAdapter
      open={plusMenuOpen}
      onOpenChange={setPlusMenuOpen}
      items={adapterPlusMenuItems}
      disabled={disabled}
      side="top"
      align="start"
      unstyled={unstyled}
      ariaLabel={labels.moreActions}
      popupClassName={cx(!unstyled && 'kumi-ai-plus-menu') || undefined}
      trigger={
        <button
          type="button"
          aria-label={labels.moreActions}
          disabled={disabled}
          data-slot="composer-plus"
          className={
            cx(
              !unstyled && 'kumi-icon-btn kumi-ai-composer-icon-btn kumi-ai-composer-plus-btn',
              classNames?.plusButton
            ) || undefined
          }
        >
          <Plus size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      }
    />
  ) : onAttachFiles ? (
    <IconButtonAdapter
      label={labels.attachFiles}
      icon={<Plus size={16} strokeWidth={1.9} aria-hidden="true" />}
      disabled={disabled}
      unstyled={unstyled}
      data-slot="composer-plus"
      className={
        cx(
          !unstyled && 'kumi-ai-composer-icon-btn kumi-ai-composer-plus-btn',
          classNames?.plusButton
        ) || undefined
      }
      onClick={() => {
        if (!disabled) fileInputRef.current?.click()
      }}
    />
  ) : null

  const voiceMicButton: ReactNode =
    voiceState === 'idle' && onVoiceToggle ? (
      <IconButtonAdapter
        label={labels.voiceInput}
        icon={<Mic size={15.5} strokeWidth={1.9} aria-hidden="true" />}
        disabled={disabled}
        unstyled={unstyled}
        data-slot="composer-voice-btn"
        className={
          cx(
            !unstyled && 'kumi-ai-composer-icon-btn kumi-ai-composer-voice-btn',
            classNames?.voiceButton
          ) || undefined
        }
        onClick={() => {
          if (!disabled) onVoiceToggle()
        }}
      />
    ) : null

  const submitOrStopButton: ReactNode = streaming ? (
    <TooltipAdapter label={labels.stop} disabled={disabled} unstyled={unstyled}>
      <button
        type="button"
        aria-label={labels.stop}
        disabled={disabled}
        data-slot="composer-submit"
        data-action="stop"
        className={
          cx(!unstyled && 'kumi-ai-composer-submit', classNames?.submitButton) || undefined
        }
        onClick={() => {
          if (!disabled) onStop?.()
        }}
      >
        <Square size={10.5} fill="currentColor" strokeWidth={0} aria-hidden="true" />
      </button>
    </TooltipAdapter>
  ) : (
    <TooltipAdapter label={labels.send} disabled={!canSubmit} unstyled={unstyled}>
      <button
        type="button"
        aria-label={labels.send}
        disabled={!canSubmit}
        data-slot="composer-submit"
        data-action="send"
        className={
          cx(!unstyled && 'kumi-ai-composer-submit', classNames?.submitButton) || undefined
        }
        onClick={triggerSubmit}
      >
        <ArrowUp size={16} strokeWidth={2.25} aria-hidden="true" />
      </button>
    </TooltipAdapter>
  )

  const compactRightControl: ReactNode = streaming
    ? submitOrStopButton
    : onVoiceToggle && !canSubmit
      ? voiceMicButton
      : submitOrStopButton

  const safeReplyThumb =
    replyingTo && !replyingTo.deleted ? sanitizePreviewUrl(replyingTo.thumbnailUrl) : undefined

  return (
    <div
      {...rest}
      ref={mergedRootRef}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="composer-root"
      data-layout={isCompactPill ? 'compact' : 'expanded'}
      data-compact-capable={isCompactCapable ? '' : undefined}
      data-expanded={isExpanded ? '' : undefined}
      data-voice-state={voiceState !== 'idle' ? voiceState : undefined}
      data-disabled={disabled ? '' : undefined}
      data-streaming={streaming ? '' : undefined}
      data-drop-active={showDropOverlay ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-composer', classNames?.root, className) || undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onBlur={(event) => {
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null
        const leftComposer =
          !related ||
          (!event.currentTarget.contains(related) && !suggestionsRef.current?.contains(related))
        if (suggestionsOpen && leftComposer) {
          setTrigger(null)
        }
        if (
          leftComposer &&
          isCompactCapable &&
          isExpanded &&
          !plusMenuOpen &&
          value.trim().length === 0 &&
          attachments.length === 0 &&
          !replyingTo &&
          voiceState === 'idle'
        ) {
          setExpandedState(false)
        }
        rest.onBlur?.(event)
      }}
    >
      {/* Hidden file input kept mounted across compact ↔ expanded transitions */}
      {onAttachFiles ? (
        <input
          ref={fileInputRef}
          type="file"
          hidden
          disabled={disabled}
          accept={accept}
          multiple={multiple}
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleFileChange}
        />
      ) : null}

      {/* Portaled / Slash Command & @ Context Mention Suggestion Popover (escapes overflow:hidden ancestors) */}
      {suggestionsOpen ? (
        <PortalAdapter unstyled={unstyled}>
          <div
            ref={suggestionsRef}
            dir={resolvedDir}
            data-kumi-scope={unstyled ? undefined : ''}
            data-kumi-density={unstyled ? undefined : density}
            data-theme={!unstyled ? anchorRect?.mirroredTheme : undefined}
            data-slot="composer-suggestions"
            data-kind={validTrigger?.kind}
            data-placement={anchorRect?.placement ?? 'top'}
            style={suggestionsStyle}
            className={
              cx(!unstyled && 'kumi-ai-composer-suggestions', classNames?.suggestions) || undefined
            }
            onMouseDown={(event) => event.preventDefault()}
            onBlur={(event) => {
              const related = event.relatedTarget instanceof Node ? event.relatedTarget : null
              if (
                !related ||
                (!event.currentTarget.contains(related) && !rootElRef.current?.contains(related))
              ) {
                setTrigger(null)
              }
            }}
          >
            <div className={cx(!unstyled && 'kumi-ai-suggestions-head') || undefined}>
              <span>{validTrigger?.kind === 'slash' ? labels.slashCommands : labels.mentions}</span>
              <kbd className={cx(!unstyled && 'kumi-ai-suggestions-kbd') || undefined}>
                {labels.escapeKey}
              </kbd>
            </div>
            {suggestionOptions.length === 0 ? (
              <div
                role="status"
                className={cx(!unstyled && 'kumi-ai-suggestions-empty') || undefined}
              >
                {labels.noSuggestions}
              </div>
            ) : (
              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label={validTrigger?.kind === 'slash' ? labels.slashCommands : labels.mentions}
                data-scroll-top={listOverflow.top ? '' : undefined}
                data-scroll-bottom={listOverflow.bottom ? '' : undefined}
                className={cx(!unstyled && 'kumi-ai-suggestions-list') || undefined}
                onScroll={syncListOverflow}
              >
                {suggestionOptions.map((opt, idx) => {
                  const isActive = idx === clampedActiveIndex
                  const key = opt.kind === 'slash' ? `s-${opt.item.id}` : `m-${opt.item.id}`
                  return (
                    <button
                      key={key}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      data-active={isActive ? '' : undefined}
                      className={cx(!unstyled && 'kumi-ai-suggestion-item') || undefined}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => applySuggestion(opt)}
                    >
                      <span
                        className={cx(!unstyled && 'kumi-ai-suggestion-icon') || undefined}
                        aria-hidden="true"
                      >
                        {opt.item.icon ??
                          (opt.kind === 'slash' ? (
                            <Slash size={12.5} aria-hidden="true" />
                          ) : (
                            <AtSign size={12.5} aria-hidden="true" />
                          ))}
                      </span>
                      <span className={cx(!unstyled && 'kumi-ai-suggestion-body') || undefined}>
                        <span
                          className={cx(!unstyled && 'kumi-ai-suggestion-title-row') || undefined}
                        >
                          <span
                            className={cx(!unstyled && 'kumi-ai-suggestion-title') || undefined}
                          >
                            {opt.kind === 'slash' ? `/${opt.item.command}` : opt.item.label}
                          </span>
                          {opt.kind === 'slash' && opt.item.label !== opt.item.command ? (
                            <span
                              className={cx(!unstyled && 'kumi-ai-suggestion-sub') || undefined}
                            >
                              {opt.item.label}
                            </span>
                          ) : null}
                          {opt.kind === 'mention' && opt.item.kind ? (
                            <span
                              className={cx(!unstyled && 'kumi-ai-suggestion-tag') || undefined}
                            >
                              {opt.item.kind}
                            </span>
                          ) : null}
                        </span>
                        {(opt.kind === 'slash' ? opt.item.description : opt.item.subtitle) ? (
                          <span className={cx(!unstyled && 'kumi-ai-suggestion-desc') || undefined}>
                            {opt.kind === 'slash' ? opt.item.description : opt.item.subtitle}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </PortalAdapter>
      ) : null}

      {/* Quote Reply Preview Bar */}
      {replyingTo ? (
        <div
          data-slot="composer-quote"
          className={cx(!unstyled && 'kumi-ai-composer-quote', classNames?.quoteBar) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-ai-quote-bar') || undefined} aria-hidden="true" />
          {safeReplyThumb ? (
            <img
              src={safeReplyThumb}
              alt=""
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-ai-quote-thumb') || undefined}
            />
          ) : null}
          <div className={cx(!unstyled && 'kumi-ai-quote-content') || undefined}>
            <span className={cx(!unstyled && 'kumi-ai-quote-author') || undefined}>
              {labels.replyingTo(replyingTo.authorName)}
            </span>
            <span
              data-deleted={replyingTo.deleted ? '' : undefined}
              className={cx(!unstyled && 'kumi-ai-quote-text') || undefined}
            >
              {replyingTo.deleted
                ? labels.quoteDeleted
                : replyingTo.previewText ||
                  (replyingTo.attachmentCount
                    ? labels.attachmentsLabel(replyingTo.attachmentCount)
                    : '')}
            </span>
          </div>
          {onCancelReply ? (
            <button
              type="button"
              aria-label={labels.cancelReply}
              disabled={disabled}
              className={cx(!unstyled && 'kumi-ai-composer-quote-dismiss') || undefined}
              onClick={() => {
                if (!disabled) onCancelReply()
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Attachments Strip */}
      {attachments.length > 0 ? (
        <div
          data-slot="composer-attachments"
          className={
            cx(!unstyled && 'kumi-ai-composer-attachments', classNames?.attachments) || undefined
          }
        >
          {attachments.map((att) => {
            const safeThumb = resolveAttachmentThumbnailUrl(att)
            return (
              <span
                key={att.id}
                data-has-preview={safeThumb ? '' : undefined}
                className={cx(!unstyled && 'kumi-ai-attachment-chip') || undefined}
              >
                {safeThumb ? (
                  <img
                    src={safeThumb}
                    alt=""
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-ai-attachment-thumb') || undefined}
                  />
                ) : (
                  renderFileCategoryIcon(att, 13)
                )}
                <span className={cx(!unstyled && 'kumi-ai-attachment-name') || undefined}>
                  {att.name}
                </span>
                {att.size !== undefined ? (
                  <span className={cx(!unstyled && 'kumi-ai-attachment-size') || undefined}>
                    {formatAttachmentBytes(att.size)}
                  </span>
                ) : null}
                {onRemoveAttachment ? (
                  <button
                    type="button"
                    aria-label={labels.removeAttachment(att.name)}
                    disabled={disabled}
                    className={cx(!unstyled && 'kumi-ai-attachment-remove') || undefined}
                    onClick={() => {
                      if (!disabled) onRemoveAttachment(att.id)
                    }}
                  >
                    <X size={11.5} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            )
          })}
        </div>
      ) : null}

      {/* Voice Recording / Transcribing Indicator Bar */}
      {voiceState === 'recording' ? (
        <div
          role="status"
          aria-label={labels.voiceRecording}
          data-slot="composer-voice"
          data-voice-state="recording"
          className={cx(!unstyled && 'kumi-ai-composer-voice', classNames?.voiceBar) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-ai-voice-dot') || undefined} aria-hidden="true" />
          <span className={cx(!unstyled && 'kumi-ai-voice-wave') || undefined} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          {voiceDuration ? (
            <span className={cx(!unstyled && 'kumi-ai-voice-duration') || undefined}>
              {voiceDuration}
            </span>
          ) : null}
          <div className={cx(!unstyled && 'kumi-ai-voice-actions') || undefined}>
            {onVoiceCancel ? (
              <button
                type="button"
                aria-label={labels.voiceCancel}
                disabled={disabled}
                className={cx(!unstyled && 'kumi-ai-voice-cancel-btn') || undefined}
                onClick={() => {
                  if (!disabled) onVoiceCancel()
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
            {onVoiceToggle ? (
              <button
                type="button"
                aria-label={labels.voiceStop}
                disabled={disabled}
                className={cx(!unstyled && 'kumi-ai-voice-done-btn') || undefined}
                onClick={() => {
                  if (!disabled) onVoiceToggle()
                }}
              >
                <Check size={13} strokeWidth={2.3} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : voiceState === 'transcribing' ? (
        <div
          role="status"
          aria-label={labels.voiceTranscribing}
          data-slot="composer-voice"
          data-voice-state="transcribing"
          className={cx(!unstyled && 'kumi-ai-composer-voice', classNames?.voiceBar) || undefined}
        >
          <Loader2
            size={14}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-ai-spin') || undefined}
          />
        </div>
      ) : null}

      {/* Main Input Row (single-line pill when compact & at rest; full-width auto-grow textarea when expanded) */}
      <div className={cx(!unstyled && 'kumi-ai-composer-main') || undefined}>
        {isCompactPill ? plusOrAttachControl : null}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={disabled}
          role={hasAnySuggestions ? 'combobox' : undefined}
          aria-label={labels.composerLabel}
          aria-haspopup={hasAnySuggestions ? 'listbox' : undefined}
          aria-expanded={hasAnySuggestions ? suggestionsOpen : undefined}
          aria-controls={hasVisibleListbox ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          aria-autocomplete={hasAnySuggestions ? 'list' : undefined}
          placeholder={placeholder ?? labels.composerPlaceholder}
          data-slot="composer-textarea"
          style={{ maxHeight: isCompactPill ? 24 : maxHeight }}
          className={
            cx(!unstyled && 'kumi-ai-composer-textarea', classNames?.textarea) || undefined
          }
          onFocus={() => {
            if (isCompactCapable && !isExpanded && !disabled) {
              setExpandedState(true)
            }
          }}
          onChange={handleTextareaChange}
          onSelect={handleTextareaSelect}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={(event) => {
            isComposingRef.current = false
            if (hasAnySuggestions) {
              const next = event.currentTarget.value
              const caret = event.currentTarget.selectionStart ?? next.length
              const detected = detectSuggestionTrigger(next, caret, hasSlash, hasMentions)
              setTrigger(detected)
              setActiveIndex(0)
            }
          }}
        />
        {isCompactPill ? compactRightControl : null}
      </div>

      {/* Expanded Bottom Toolbar */}
      {!isCompactPill ? (
        <div
          data-slot="composer-footer"
          className={cx(!unstyled && 'kumi-ai-composer-footer', classNames?.footer) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-ai-composer-tools') || undefined}>
            {plusOrAttachControl}
            {hasSlash ? (
              <IconButtonAdapter
                label={labels.slashCommands}
                icon={<Slash size={14.5} strokeWidth={1.9} aria-hidden="true" />}
                active={validTrigger?.kind === 'slash'}
                disabled={disabled}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-ai-composer-icon-btn') || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => openTriggerMenuFromButton('slash')}
              />
            ) : null}
            {hasMentions ? (
              <IconButtonAdapter
                label={labels.mentions}
                icon={<AtSign size={14.5} strokeWidth={1.9} aria-hidden="true" />}
                active={validTrigger?.kind === 'mention'}
                disabled={disabled}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-ai-composer-icon-btn') || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => openTriggerMenuFromButton('mention')}
              />
            ) : null}
            {modelOptions && modelOptions.length > 0 ? (
              <div data-slot="composer-model-selector">
                <SelectAdapter
                  value={resolvedModelValue}
                  options={modelOptions}
                  onValueChange={handleModelChange}
                  placeholder={modelLabel ?? labels.modelSelector}
                  ariaLabel={modelLabel ?? labels.modelSelector}
                  disabled={disabled}
                  size="sm"
                  side="top"
                  align="start"
                  unstyled={unstyled}
                  className={
                    cx(!unstyled && 'kumi-ai-composer-model-select', classNames?.modelSelector) ||
                    undefined
                  }
                />
              </div>
            ) : null}
            {toolbarStart}
            {leadingSlot}
          </div>

          <div className={cx(!unstyled && 'kumi-ai-composer-actions') || undefined}>
            {toolbarEnd}
            {trailingSlot}
            {voiceMicButton}
            {submitOrStopButton}
          </div>
        </div>
      ) : null}

      {showDropOverlay ? (
        <div
          data-slot="composer-drop-overlay"
          className={
            cx(!unstyled && 'kumi-ai-composer-drop-overlay', classNames?.dropOverlay) || undefined
          }
        >
          <span>{labels.dropFilesHint}</span>
        </div>
      ) : null}
    </div>
  )
}

function detectSuggestionTrigger(
  text: string,
  caret: number,
  enableSlash: boolean,
  enableMention: boolean
): ActiveSuggestionTrigger | null {
  if (caret <= 0) return null
  let idx = caret - 1
  while (idx >= 0) {
    const ch = text[idx]
    if (ch === undefined || /\s/.test(ch)) {
      return null
    }
    if ((ch === '/' && enableSlash) || (ch === '@' && enableMention)) {
      const prev = idx > 0 ? text[idx - 1] : ''
      if (prev === '' || /\s/.test(prev ?? '')) {
        return {
          kind: ch === '/' ? 'slash' : 'mention',
          startIndex: idx,
          endIndex: caret,
          query: text.slice(idx + 1, caret)
        }
      }
      return null
    }
    idx -= 1
  }
  return null
}

function hasFileTransfer(event: ReactDragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

function extractClipboardFiles(data: DataTransfer): File[] {
  if (data.files && data.files.length > 0) {
    return Array.from(data.files)
  }
  const collected: File[] = []
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) {
          collected.push(file)
        }
      }
    }
  }
  return collected
}

function resolveElementTheme(el: Element): 'dark' | 'light' | undefined {
  const attr = el.getAttribute('data-theme')
  if (attr === 'dark' || attr === 'light') {
    return attr
  }
  if (el.classList.contains('dark')) {
    return 'dark'
  }
  return undefined
}
