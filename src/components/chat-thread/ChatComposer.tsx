'use client'
// IME-safe auto-growing chat composer with @mention and #channel autocomplete, file attach, and drag-drop for @jeryfan/kumi/chat-thread (L2 shell domain).
import { ArrowUp, AtSign, FileText, Hash, Paperclip, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  DirectionAdapter,
  IconButtonAdapter,
  PortalAdapter,
  TooltipAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  DEFAULT_CHAT_THREAD_LABELS,
  type ChatComposerProps,
  type ChatMentionCandidate,
  type ChatMessageAttachment
} from './types.js'
import { sanitizeImageUrl } from './urlSafety.js'

const EMPTY_CANDIDATES: readonly ChatMentionCandidate[] = []
const EMPTY_ATTACHMENTS: readonly ChatMessageAttachment[] = []
const DEFAULT_CHANNEL_MAX_HEIGHT = 160
const DEFAULT_COMMENTS_MAX_HEIGHT = 120
const SUGGESTIONS_GAP = 6
const SUGGESTIONS_VIEWPORT_MARGIN = 8
const SUGGESTIONS_MAX_HEIGHT = 220

interface ActiveAutocompleteTrigger {
  readonly kind: 'mention' | 'channel'
  readonly startIndex: number
  readonly endIndex: number
  readonly query: string
  readonly insertedLeadingSpace?: boolean
}

interface SuggestionsAnchorRect {
  readonly left: number
  readonly width: number
  readonly maxHeight: number
  readonly placement: 'top' | 'bottom'
  readonly top?: number
  readonly bottom?: number
}

export function ChatComposer({
  variant = 'channel',
  density: propDensity,
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  onSubmit,
  disabled = false,
  placeholder,
  maxHeight,
  mentions = EMPTY_CANDIDATES,
  channels = EMPTY_CANDIDATES,
  onSelectMention,
  onSelectChannel,
  onAttachFiles,
  pendingAttachments = EMPTY_ATTACHMENTS,
  onRemovePendingAttachment,
  accept,
  multiple = true,
  leadingSlot,
  trailingSlot,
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
}: ChatComposerProps): ReactNode {
  const { dir, density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const explicitDir = rest.dir === 'ltr' || rest.dir === 'rtl' ? rest.dir : undefined
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const resolvedMaxHeight =
    maxHeight ?? (variant === 'comments' ? DEFAULT_COMMENTS_MAX_HEIGHT : DEFAULT_CHANNEL_MAX_HEIGHT)
  const rawListboxId = useId()
  const listboxId = sanitizeDomId('kumi-chat-suggestions', rawListboxId)
  const labels = useMemo(() => ({ ...DEFAULT_CHAT_THREAD_LABELS, ...customLabels }), [customLabels])

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const [dropActive, setDropActive] = useState(false)
  const [trigger, setTrigger] = useState<ActiveAutocompleteTrigger | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [anchorRect, setAnchorRect] = useState<SuggestionsAnchorRect | null>(null)

  const rootElRef = useRef<HTMLDivElement | null>(null)
  const suggestionsRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const isComposingRef = useRef(false)
  const focusFrameRef = useRef<number | null>(null)

  const setRootRef = useMemo(() => mergeRefs<HTMLDivElement>(rootElRef, ref), [ref])

  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue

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

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    const prevScrollTop = el.scrollTop
    el.style.height = 'auto'
    const scrollH = el.scrollHeight
    const nextHeight = Math.min(scrollH, resolvedMaxHeight)
    el.style.height = `${Math.max(variant === 'comments' ? 22 : 24, nextHeight)}px`
    const exceedsMax = scrollH > resolvedMaxHeight
    el.style.overflowY = exceedsMax ? 'auto' : 'hidden'
    if (exceedsMax) {
      el.scrollTop = prevScrollTop
    }
  }, [resolvedMaxHeight, variant])

  useIsomorphicLayoutEffect(() => {
    syncTextareaHeight()
  }, [value, syncTextareaHeight])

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

  const hasMentions = mentions.length > 0
  const hasChannels = channels.length > 0
  const hasAnyAutocomplete = hasMentions || hasChannels

  const validTrigger = useMemo<ActiveAutocompleteTrigger | null>(() => {
    if (!trigger || disabled) return null
    const expectedPrefix = trigger.kind === 'mention' ? '@' : '#'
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

  const candidates = useMemo<readonly ChatMentionCandidate[]>(() => {
    if (!validTrigger) return []
    const source = validTrigger.kind === 'mention' ? mentions : channels
    const q = validTrigger.query.trim().toLowerCase()
    if (!q) return source
    return source.filter((item) =>
      `${item.label} ${item.subtitle ?? ''} ${item.id}`.toLowerCase().includes(q)
    )
  }, [validTrigger, mentions, channels])

  const suggestionsOpen = Boolean(validTrigger)
  const clampedActiveIndex =
    candidates.length > 0 ? Math.min(activeIndex, candidates.length - 1) : -1
  const activeOptionId =
    suggestionsOpen && clampedActiveIndex >= 0
      ? `${listboxId}-opt-${clampedActiveIndex}`
      : undefined

  useEffect(() => {
    if (!suggestionsOpen || clampedActiveIndex < 0) return
    const el = listRef.current?.querySelector<HTMLElement>('[data-active]')
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [suggestionsOpen, clampedActiveIndex])

  const applyCandidate = useCallback(
    (candidate: ChatMentionCandidate) => {
      const currentTrigger = validTrigger
      const prefix = currentTrigger?.kind === 'channel' ? '#' : '@'
      const replacement = candidate.insertText ?? `${prefix}${candidate.label} `

      if (currentTrigger) {
        const before = value.slice(0, currentTrigger.startIndex)
        const after = value.slice(currentTrigger.endIndex)
        setValue(`${before}${replacement}${after}`)
        focusTextareaAt(before.length + replacement.length)
      } else {
        const spacer = value.length > 0 && !/\s$/.test(value) ? ' ' : ''
        setValue(`${value}${spacer}${replacement}`)
      }

      setTrigger(null)
      setActiveIndex(0)
      if (currentTrigger?.kind === 'channel') {
        onSelectChannel?.(candidate)
      } else {
        onSelectMention?.(candidate)
      }
    },
    [validTrigger, value, setValue, focusTextareaAt, onSelectChannel, onSelectMention]
  )

  const openTriggerFromButton = useCallback(
    (kind: 'mention' | 'channel') => {
      if (disabled) return
      const prefixChar = kind === 'mention' ? '@' : '#'

      if (validTrigger && validTrigger.query === '') {
        if (validTrigger.kind === kind) {
          const removeStart = Math.max(
            0,
            validTrigger.startIndex - (validTrigger.insertedLeadingSpace ? 1 : 0)
          )
          setValue(`${value.slice(0, removeStart)}${value.slice(validTrigger.endIndex)}`)
          setTrigger(null)
          focusTextareaAt(removeStart)
          return
        }
        setValue(
          `${value.slice(0, validTrigger.startIndex)}${prefixChar}${value.slice(validTrigger.endIndex)}`
        )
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
      const startIndex = before.length + (needsSpace ? 1 : 0)
      const endIndex = startIndex + 1

      setValue(`${before}${inserted}${after}`)
      setTrigger({ kind, startIndex, endIndex, query: '', insertedLeadingSpace: needsSpace })
      setActiveIndex(0)
      focusTextareaAt(endIndex)
    },
    [disabled, validTrigger, value, setValue, focusTextareaAt]
  )

  const canSubmit = !disabled && (value.trim().length > 0 || pendingAttachments.length > 0)

  const triggerSubmit = useCallback(() => {
    if (!canSubmit) return
    setTrigger(null)
    const trimmed = value.trim()
    onSubmit?.(trimmed)
    if (controlledValue === undefined) {
      setUncontrolledValue('')
      onValueChange?.('')
    }
  }, [canSubmit, value, onSubmit, controlledValue, onValueChange])

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const next = event.target.value
    const caret = event.target.selectionStart ?? next.length
    setValue(next)

    if (!hasAnyAutocomplete || isComposingRef.current) {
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

    const detected = detectAutocompleteTrigger(next, caret, hasMentions, hasChannels)
    setTrigger(detected)
    setActiveIndex(0)
  }

  const handleTextareaSelect = (): void => {
    if (!validTrigger || !hasAnyAutocomplete || isComposingRef.current) return
    const el = textareaRef.current
    if (!el) return
    const caret = el.selectionStart ?? el.value.length
    if (caret !== el.selectionEnd) {
      setTrigger(null)
      return
    }
    const detected = detectAutocompleteTrigger(el.value, caret, hasMentions, hasChannels)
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
        if (candidates.length > 0) {
          setActiveIndex((prev) => (prev + 1) % candidates.length)
        }
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (candidates.length > 0) {
          setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length)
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
        const picked = clampedActiveIndex >= 0 ? candidates[clampedActiveIndex] : undefined
        if (picked) {
          event.preventDefault()
          applyCandidate(picked)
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
    const selected = multiple ? files : files.slice(0, 1)
    if (selected.length > 0) {
      onAttachFiles?.(selected)
    }
  }

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragEnter?.(event)
    if (!canDropFiles || !hasFileTransfer(event)) return
    event.preventDefault()
    setDropActive(true)
  }

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragOver?.(event)
    if (!canDropFiles || !hasFileTransfer(event)) return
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
  const hasVisibleListbox = suggestionsOpen && candidates.length > 0
  const resolvedPlaceholder =
    placeholder ??
    (variant === 'comments' ? labels.commentsPlaceholder : labels.composerPlaceholder)

  const updateSuggestionsAnchor = useCallback(() => {
    const el = rootElRef.current
    if (!el || typeof window === 'undefined') return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth || 1024
    const vh = window.innerHeight || 768
    const width =
      rect.width > 0
        ? Math.min(rect.width, Math.max(180, vw - SUGGESTIONS_VIEWPORT_MARGIN * 2))
        : 260
    const left = Math.max(
      SUGGESTIONS_VIEWPORT_MARGIN,
      Math.min(rect.left, vw - width - SUGGESTIONS_VIEWPORT_MARGIN)
    )
    const spaceAbove = Math.max(0, rect.top - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_MARGIN)
    const spaceBelow = Math.max(0, vh - rect.bottom - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_MARGIN)
    const placeBelow = spaceAbove < 120 && spaceBelow > spaceAbove

    const nextRect: SuggestionsAnchorRect = placeBelow
      ? {
          left,
          width,
          placement: 'bottom',
          top: rect.bottom + SUGGESTIONS_GAP,
          maxHeight: Math.min(SUGGESTIONS_MAX_HEIGHT, Math.max(100, spaceBelow))
        }
      : {
          left,
          width,
          placement: 'top',
          bottom: Math.max(SUGGESTIONS_VIEWPORT_MARGIN, vh - rect.top + SUGGESTIONS_GAP),
          maxHeight: Math.min(
            SUGGESTIONS_MAX_HEIGHT,
            Math.max(100, spaceAbove || SUGGESTIONS_MAX_HEIGHT)
          )
        }

    setAnchorRect((prev) =>
      prev &&
      prev.left === nextRect.left &&
      prev.width === nextRect.width &&
      prev.maxHeight === nextRect.maxHeight &&
      prev.placement === nextRect.placement &&
      prev.top === nextRect.top &&
      prev.bottom === nextRect.bottom
        ? prev
        : nextRect
    )
  }, [])

  useIsomorphicLayoutEffect(() => {
    if (!suggestionsOpen) {
      setAnchorRect(null)
      return
    }
    updateSuggestionsAnchor()
    let rafId: number | null = null
    const scheduleAnchorUpdate = (): void => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        updateSuggestionsAnchor()
      })
    }
    window.addEventListener('resize', scheduleAnchorUpdate, { passive: true })
    window.addEventListener('scroll', scheduleAnchorUpdate, { capture: true, passive: true })
    const el = rootElRef.current
    const observer =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleAnchorUpdate) : null
    if (el && observer) {
      observer.observe(el)
    }
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      window.removeEventListener('resize', scheduleAnchorUpdate)
      window.removeEventListener('scroll', scheduleAnchorUpdate, true)
      observer?.disconnect()
    }
  }, [suggestionsOpen, value, candidates.length, updateSuggestionsAnchor])

  const suggestionsStyle: CSSProperties | undefined = anchorRect
    ? {
        left: anchorRect.left,
        width: anchorRect.width,
        maxHeight: anchorRect.maxHeight,
        ...(anchorRect.placement === 'bottom'
          ? { top: anchorRect.top }
          : { bottom: anchorRect.bottom })
      }
    : undefined

  const composerNode = (
    <div
      {...rest}
      ref={setRootRef}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-variant={variant}
      data-slot="chat-composer"
      data-disabled={disabled ? '' : undefined}
      data-drop-active={showDropOverlay ? '' : undefined}
      className={cx(!unstyled && 'kumi-chat-composer', classNames?.root, className) || undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onBlur={(event) => {
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null
        if (
          suggestionsOpen &&
          (!related ||
            (!event.currentTarget.contains(related) && !suggestionsRef.current?.contains(related)))
        ) {
          setTrigger(null)
        }
        rest.onBlur?.(event)
      }}
    >
      {suggestionsOpen ? (
        <PortalAdapter unstyled={unstyled}>
          <div
            ref={suggestionsRef}
            dir={resolvedDir}
            data-kumi-density={unstyled ? undefined : effectiveDensity}
            data-slot="chat-composer-suggestions"
            data-kind={validTrigger?.kind}
            data-placement={anchorRect?.placement ?? 'top'}
            style={suggestionsStyle}
            className={
              cx(!unstyled && 'kumi-chat-composer-suggestions', classNames?.suggestions) ||
              undefined
            }
            onMouseDown={(event) => event.preventDefault()}
          >
            <div className={cx(!unstyled && 'kumi-chat-suggestions-head') || undefined}>
              <span>
                {validTrigger?.kind === 'channel' ? labels.channelsHeading : labels.mentionsHeading}
              </span>
              <kbd className={cx(!unstyled && 'kumi-chat-suggestions-kbd') || undefined}>
                {labels.escapeKey}
              </kbd>
            </div>
            {candidates.length === 0 ? (
              <div
                role="status"
                className={cx(!unstyled && 'kumi-chat-suggestions-empty') || undefined}
              >
                {labels.noSuggestions}
              </div>
            ) : (
              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label={
                  validTrigger?.kind === 'channel' ? labels.channelsHeading : labels.mentionsHeading
                }
                className={cx(!unstyled && 'kumi-chat-suggestions-list') || undefined}
              >
                {candidates.map((candidate, idx) => {
                  const isActive = idx === clampedActiveIndex
                  const safeAvatarUrl = sanitizeImageUrl(candidate.avatarUrl)
                  return (
                    <button
                      key={candidate.id}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      data-active={isActive ? '' : undefined}
                      className={cx(!unstyled && 'kumi-chat-suggestion-item') || undefined}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => applyCandidate(candidate)}
                    >
                      <span
                        className={cx(!unstyled && 'kumi-chat-suggestion-icon') || undefined}
                        aria-hidden="true"
                      >
                        {candidate.icon ??
                          (safeAvatarUrl ? (
                            <img
                              src={safeAvatarUrl}
                              alt={candidate.label}
                              className={
                                cx(!unstyled && 'kumi-chat-suggestion-avatar') || undefined
                              }
                            />
                          ) : validTrigger?.kind === 'channel' ? (
                            <Hash size={13} />
                          ) : candidate.initials ? (
                            <span
                              className={
                                cx(!unstyled && 'kumi-chat-suggestion-initials') || undefined
                              }
                            >
                              {candidate.initials.slice(0, 2)}
                            </span>
                          ) : (
                            <AtSign size={13} />
                          ))}
                      </span>
                      <span className={cx(!unstyled && 'kumi-chat-suggestion-main') || undefined}>
                        <span
                          className={cx(!unstyled && 'kumi-chat-suggestion-label') || undefined}
                        >
                          {validTrigger?.kind === 'channel'
                            ? `#${candidate.label}`
                            : `@${candidate.label}`}
                        </span>
                        {candidate.subtitle ? (
                          <span
                            className={cx(!unstyled && 'kumi-chat-suggestion-sub') || undefined}
                          >
                            {candidate.subtitle}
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

      {pendingAttachments.length > 0 ? (
        <div
          data-slot="chat-composer-attachments"
          className={
            cx(!unstyled && 'kumi-chat-composer-attachments', classNames?.attachments) || undefined
          }
        >
          {pendingAttachments.map((att) => (
            <div
              key={att.id}
              className={cx(!unstyled && 'kumi-chat-pending-attachment') || undefined}
            >
              <span
                className={cx(!unstyled && 'kumi-chat-pending-icon') || undefined}
                aria-hidden="true"
              >
                {att.icon ?? <FileText size={12.5} />}
              </span>
              <span className={cx(!unstyled && 'kumi-chat-pending-name') || undefined}>
                {att.name}
              </span>
              {att.meta ? (
                <span className={cx(!unstyled && 'kumi-chat-pending-meta') || undefined}>
                  {att.meta}
                </span>
              ) : null}
              {onRemovePendingAttachment ? (
                <button
                  type="button"
                  aria-label={labels.removeAttachment(att.name)}
                  className={cx(!unstyled && 'kumi-chat-pending-remove') || undefined}
                  onClick={() => onRemovePendingAttachment(att.id)}
                >
                  <X size={11.5} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder={resolvedPlaceholder}
        aria-label={labels.composerLabel}
        role={hasAnyAutocomplete ? 'combobox' : undefined}
        aria-autocomplete={hasAnyAutocomplete ? 'list' : undefined}
        aria-expanded={hasAnyAutocomplete ? hasVisibleListbox : undefined}
        aria-controls={hasVisibleListbox ? listboxId : undefined}
        aria-activedescendant={hasVisibleListbox ? activeOptionId : undefined}
        data-slot="chat-composer-textarea"
        className={
          cx(!unstyled && 'kumi-chat-composer-textarea', classNames?.textarea) || undefined
        }
        onChange={handleTextareaChange}
        onSelect={handleTextareaSelect}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={(event) => {
          isComposingRef.current = false
          if (hasAnyAutocomplete) {
            const caret = event.currentTarget.selectionStart ?? event.currentTarget.value.length
            const detected = detectAutocompleteTrigger(
              event.currentTarget.value,
              caret,
              hasMentions,
              hasChannels
            )
            setTrigger(detected)
            setActiveIndex(0)
          }
        }}
      />

      <div
        data-slot="chat-composer-footer"
        className={cx(!unstyled && 'kumi-chat-composer-footer', classNames?.footer) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-chat-composer-tools') || undefined}>
          {onAttachFiles ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept={accept}
                multiple={multiple}
                hidden
                tabIndex={-1}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-chat-composer-file-input') || undefined}
                onChange={handleFileChange}
              />
              <IconButtonAdapter
                label={labels.attachFiles}
                icon={<Paperclip size={13.5} aria-hidden="true" />}
                disabled={disabled}
                unstyled={unstyled}
                className={
                  cx(!unstyled && 'kumi-chat-composer-tool-btn', classNames?.attachButton) ||
                  undefined
                }
                onClick={() => fileInputRef.current?.click()}
              />
            </>
          ) : null}

          {hasMentions ? (
            <IconButtonAdapter
              label={labels.mentionTrigger}
              icon={<AtSign size={13.5} aria-hidden="true" />}
              active={validTrigger?.kind === 'mention'}
              disabled={disabled}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-chat-composer-tool-btn') || undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openTriggerFromButton('mention')}
            />
          ) : null}

          {hasChannels ? (
            <IconButtonAdapter
              label={labels.channelTrigger}
              icon={<Hash size={13.5} aria-hidden="true" />}
              active={validTrigger?.kind === 'channel'}
              disabled={disabled}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-chat-composer-tool-btn') || undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openTriggerFromButton('channel')}
            />
          ) : null}

          {leadingSlot}
        </div>

        <div className={cx(!unstyled && 'kumi-chat-composer-actions') || undefined}>
          {trailingSlot}
          <TooltipAdapter label={labels.send} disabled={!canSubmit} unstyled={unstyled}>
            <button
              type="button"
              aria-label={labels.send}
              disabled={!canSubmit}
              data-slot="chat-composer-submit"
              className={
                cx(!unstyled && 'kumi-chat-composer-submit', classNames?.submitButton) || undefined
              }
              onClick={triggerSubmit}
            >
              <ArrowUp size={14} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </TooltipAdapter>
        </div>
      </div>

      {showDropOverlay ? (
        <div
          data-slot="chat-composer-drop-overlay"
          className={
            cx(!unstyled && 'kumi-chat-composer-drop', classNames?.dropOverlay) || undefined
          }
        >
          <span>{labels.dropFilesHint}</span>
        </div>
      ) : null}
    </div>
  )

  return explicitDir ? (
    <DirectionAdapter direction={explicitDir}>{composerNode}</DirectionAdapter>
  ) : (
    composerNode
  )
}

const AUTOCOMPLETE_TRIGGER_RE =
  /(?:^|[\s([{<"'，。、；：！？（）【】「」『』\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])([@#])([\p{L}\p{M}\p{N}_.-]*)$/u

function detectAutocompleteTrigger(
  text: string,
  caret: number,
  enableMention: boolean,
  enableChannel: boolean
): ActiveAutocompleteTrigger | null {
  if (caret <= 0) return null
  const beforeCaret = text.slice(0, caret)
  const match = AUTOCOMPLETE_TRIGGER_RE.exec(beforeCaret)
  if (!match) return null
  const symbol = match[1]
  const query = match[2] ?? ''
  if (symbol === '@' && !enableMention) return null
  if (symbol === '#' && !enableChannel) return null
  if (symbol !== '@' && symbol !== '#') return null
  const startIndex = caret - query.length - 1
  return {
    kind: symbol === '@' ? 'mention' : 'channel',
    startIndex,
    endIndex: caret,
    query
  }
}

function hasFileTransfer(event: ReactDragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}
