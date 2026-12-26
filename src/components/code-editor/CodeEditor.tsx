'use client'
// Layered syntax-highlighted CodeEditor with keyboard ergonomics, diagnostics, and inline Find & Replace (L2 editors).
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Info,
  Search,
  WandSparkles,
  WrapText
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  type WheelEvent
} from 'react'
import {
  copyTextToClipboard,
  IconButtonAdapter,
  TooltipAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  FindReplaceBar,
  findCodeMatches,
  replaceAllCodeMatches,
  replaceSingleCodeMatch,
  type CodeSearchMatch,
  type CodeSearchResult
} from './FindReplaceBar.js'
import { getCodeLanguageLabel, normalizeCodeLanguage, tokenizeCode } from './tokenizer.js'
import {
  DEFAULT_CODE_EDITOR_LABELS,
  type CodeEditorDiagnostic,
  type CodeEditorDiagnosticSeverity,
  type CodeEditorLabels,
  type CodeEditorProps,
  type CodeToken,
  type CodeTokenType
} from './types.js'

interface CodeEditorCssStyle extends CSSProperties {
  readonly [key: `--${string}`]: string | number | undefined
}

interface CaretState {
  readonly line: number
  readonly column: number
  readonly selectionLength: number
  readonly selectedLines: number
}

interface PendingSelection {
  readonly start: number
  readonly end: number
  readonly preserveScroll?: {
    readonly top: number
    readonly left: number
  }
}

interface FindFocusRequest {
  readonly target: 'find' | 'replace'
  readonly tick: number
}

interface HighlightSegment {
  readonly type: CodeTokenType
  readonly value: string
  readonly matchState: 'none' | 'match' | 'active'
  readonly diagnosticSeverity: CodeEditorDiagnosticSeverity | null
}

const AUTO_CLOSE_PAIRS: Readonly<Record<string, string>> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`'
}

const CLOSING_PAIR_CHARS = new Set([')', ']', '}', '"', "'", '`'])
const QUOTE_CHARS = new Set(['"', "'", '`'])
const AUTO_INDENT_OPENERS = new Set(['{', '[', '(', ':'])
const MATCHING_BLOCK_CLOSERS: Readonly<Record<string, string>> = {
  '{': '}',
  '[': ']',
  '(': ')'
}

const SEVERITY_PRIORITY: Readonly<Record<CodeEditorDiagnosticSeverity, number>> = {
  error: 3,
  warning: 2,
  info: 1
}

const DEFAULT_LINE_HEIGHT_PX = 20
const COMPACT_LINE_HEIGHT_PX = 18
const FIND_BAR_TOP_INSET_PX = 8
const DEFAULT_FIND_CLEARANCE_PX = 48
const DEFAULT_REPLACE_CLEARANCE_PX = 80
const EMPTY_SEARCH_RESULT: CodeSearchResult = { matches: [], invalidRegex: false }

export function CodeEditor(props: CodeEditorProps): ReactNode {
  const {
    value: controlledValue,
    defaultValue = '',
    onValueChange,
    language = 'plain',
    wordWrap: controlledWordWrap,
    defaultWordWrap = false,
    onWordWrapChange,
    lineNumbers = true,
    tabSize: tabSizeProp = 2,
    readOnly = false,
    disabled = false,
    placeholder,
    diagnostics,
    toolbar = true,
    toolbarStart,
    toolbarEnd,
    statusBar = true,
    minHeight,
    maxHeight,
    onSave,
    onFormat,
    onFormatError,
    onCursorChange,
    ariaLabel,
    textareaId,
    density: densityProp,
    unstyled = false,
    classNames,
    labels: labelOverrides,
    editorRef,
    className,
    style,
    ref,
    ...rest
  } = props

  const kumi = useKumi()
  const density = densityProp ?? kumi.density
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (kumi.dir === 'rtl' ? 'rtl' : undefined)
  const isRtl = stampedDir === 'rtl'
  const generatedId = useId()
  const resolvedTextareaId = textareaId ?? sanitizeDomId('kumi-code', generatedId)

  const labels = useMemo<CodeEditorLabels>(
    () => ({
      ...DEFAULT_CODE_EDITOR_LABELS,
      ...labelOverrides
    }),
    [labelOverrides]
  )

  const safeTabSize = clamp(Math.round(tabSizeProp), 1, 8)
  const normalizedLanguage = useMemo(() => normalizeCodeLanguage(language), [language])
  const languageLabel = useMemo(() => getCodeLanguageLabel(language), [language])

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const rawValue = controlledValue ?? uncontrolledValue
  const value = useMemo(() => rawValue.replace(/\r\n?/g, '\n'), [rawValue])

  const [uncontrolledWordWrap, setUncontrolledWordWrap] = useState(defaultWordWrap)
  const wordWrap = controlledWordWrap ?? uncontrolledWordWrap

  const [isFocused, setIsFocused] = useState(false)
  const [tabFocusMode, setTabFocusMode] = useState(false)
  const [copied, setCopied] = useState(false)
  const [isFormatting, setIsFormatting] = useState(false)

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false)
  const [showReplace, setShowReplace] = useState(false)
  const [findFocusRequest, setFindFocusRequest] = useState<FindFocusRequest | null>(null)
  const [findQuery, setFindQuery] = useState('')
  const [replaceValue, setReplaceValue] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [useRegex, setUseRegex] = useState(false)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)
  const [findBarHeight, setFindBarHeight] = useState(0)

  // Caret & selection tracking
  const [caret, setCaret] = useState<CaretState>({
    line: 1,
    column: 1,
    selectionLength: 0,
    selectedLines: 1
  })
  const [selectionTick, setSelectionTick] = useState(0)
  const [pinnedDiagnosticLine, setPinnedDiagnosticLine] = useState<number | null>(null)
  const [wrappedLineHeights, setWrappedLineHeights] = useState<readonly number[] | null>(null)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const highlightRef = useRef<HTMLPreElement | null>(null)
  const gutterRef = useRef<HTMLDivElement | null>(null)
  const findBarRef = useRef<HTMLDivElement | null>(null)
  const findInputRef = useRef<HTMLInputElement | null>(null)
  const replaceInputRef = useRef<HTMLInputElement | null>(null)
  const pendingSelectionRef = useRef<PendingSelection | null>(null)
  const isComposingRef = useRef(false)
  const tabFocusEscapeRef = useRef(false)
  const execCommandHandledChangeRef = useRef(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const editVersionRef = useRef(0)
  const lastSyncedValueRef = useRef(value)
  const formatRunSeqRef = useRef(0)
  const findFocusSeqRef = useRef(0)
  const handledFindFocusTickRef = useRef(0)
  const lastReportedCursorRef = useRef<{ line: number; column: number }>({ line: 1, column: 1 })
  const diagnosticCycleRef = useRef<Record<CodeEditorDiagnosticSeverity, number>>({
    error: -1,
    warning: -1,
    info: -1
  })

  useIsomorphicLayoutEffect(() => {
    if (lastSyncedValueRef.current !== value) {
      lastSyncedValueRef.current = value
      editVersionRef.current += 1
    }
  }, [value])

  const mergedRootRef = useMemo(() => mergeRefs<HTMLDivElement>(rootRef, ref), [ref])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const tokenizedLines = useMemo(() => tokenizeCode(value, language), [value, language])

  const lineOffsets = useMemo(() => computeLineStartOffsets(value), [value])
  const lineCount = tokenizedLines.length
  const gutterDigits = Math.max(2, String(lineCount).length)

  const diagnosticIndex = useMemo(
    () => buildDiagnosticIndex(diagnostics, lineCount),
    [diagnostics, lineCount]
  )

  const findResult = useMemo<CodeSearchResult>(
    () =>
      findOpen ? findCodeMatches(value, findQuery, caseSensitive, useRegex) : EMPTY_SEARCH_RESULT,
    [caseSensitive, findOpen, findQuery, useRegex, value]
  )

  const clampedMatchIndex =
    findResult.matches.length > 0 ? activeMatchIndex % findResult.matches.length : 0

  const syncScrollPositions = useCallback((source: HTMLTextAreaElement): void => {
    if (highlightRef.current) {
      highlightRef.current.scrollTop = source.scrollTop
      highlightRef.current.scrollLeft = source.scrollLeft
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = source.scrollTop
    }
  }, [])

  const updateCaretState = useCallback(
    (sourceText: string, selStart: number, selEnd: number): void => {
      const next = computeCaretState(sourceText, selStart, selEnd)
      setCaret((prev) =>
        prev.line === next.line &&
        prev.column === next.column &&
        prev.selectionLength === next.selectionLength &&
        prev.selectedLines === next.selectedLines
          ? prev
          : next
      )
      setPinnedDiagnosticLine(null)
      if (
        onCursorChange &&
        (lastReportedCursorRef.current.line !== next.line ||
          lastReportedCursorRef.current.column !== next.column)
      ) {
        lastReportedCursorRef.current = { line: next.line, column: next.column }
        onCursorChange({ line: next.line, column: next.column })
      }
    },
    [onCursorChange]
  )

  const commitValue = useCallback(
    (nextValue: string, nextSelection?: PendingSelection): void => {
      editVersionRef.current += 1
      lastSyncedValueRef.current = nextValue
      if (nextSelection) {
        pendingSelectionRef.current = nextSelection
        setSelectionTick((tick) => tick + 1)
      }
      if (controlledValue === undefined) {
        setUncontrolledValue(nextValue)
      }
      onValueChange?.(nextValue)
      if (nextSelection) {
        updateCaretState(nextValue, nextSelection.start, nextSelection.end)
      }
    },
    [controlledValue, onValueChange, updateCaretState]
  )

  const applyProgrammaticEdit = useCallback(
    (textarea: HTMLTextAreaElement, edit: TextEditResult): void => {
      if (
        edit.value === value &&
        edit.start === textarea.selectionStart &&
        edit.end === textarea.selectionEnd
      ) {
        return
      }

      const canUseExecCommand =
        typeof document !== 'undefined' &&
        document.activeElement === textarea &&
        typeof document.execCommand === 'function'

      if (canUseExecCommand) {
        const prevStart = textarea.selectionStart
        const prevEnd = textarea.selectionEnd
        let execSucceeded = false
        execCommandHandledChangeRef.current = false
        try {
          textarea.setSelectionRange(edit.replaceStart, edit.replaceEnd)
          execSucceeded =
            edit.insertText.length > 0
              ? document.execCommand('insertText', false, edit.insertText)
              : document.execCommand('delete', false) ||
                document.execCommand('insertText', false, '')
        } catch {
          // Why: document.execCommand is non-standard and may throw in restricted or headless environments; fall back cleanly to controlled state updates.
          execSucceeded = false
        }

        if (execSucceeded && textarea.value.replace(/\r\n?/g, '\n') === edit.value) {
          if (!execCommandHandledChangeRef.current) {
            commitValue(edit.value, { start: edit.start, end: edit.end })
          } else {
            pendingSelectionRef.current = { start: edit.start, end: edit.end }
            setSelectionTick((tick) => tick + 1)
            textarea.setSelectionRange(edit.start, edit.end)
            updateCaretState(edit.value, edit.start, edit.end)
            syncScrollPositions(textarea)
          }
          return
        }

        if (textarea.value.replace(/\r\n?/g, '\n') === value) {
          textarea.setSelectionRange(prevStart, prevEnd)
        }
      }

      commitValue(edit.value, { start: edit.start, end: edit.end })
    },
    [commitValue, syncScrollPositions, updateCaretState, value]
  )

  // Synchronously restore programmatic selection (and optional preserved scroll) after React reconciles textarea value.
  useIsomorphicLayoutEffect(() => {
    const pending = pendingSelectionRef.current
    const textarea = textareaRef.current
    if (!pending || !textarea) return
    pendingSelectionRef.current = null
    const maxLen = textarea.value.length
    const start = clamp(pending.start, 0, maxLen)
    const end = clamp(pending.end, 0, maxLen)
    textarea.setSelectionRange(start, end)
    if (pending.preserveScroll) {
      const maxScrollTop = Math.max(0, textarea.scrollHeight - textarea.clientHeight)
      const maxScrollLeft = Math.max(0, textarea.scrollWidth - textarea.clientWidth)
      textarea.scrollTop =
        maxScrollTop > 0
          ? clamp(pending.preserveScroll.top, 0, maxScrollTop)
          : pending.preserveScroll.top
      textarea.scrollLeft =
        maxScrollLeft > 0
          ? clamp(pending.preserveScroll.left, 0, maxScrollLeft)
          : pending.preserveScroll.left
    }
    syncScrollPositions(textarea)
  }, [value, selectionTick, syncScrollPositions])

  // Keep highlight mirror and gutter scroll synchronized after value updates or wordWrap layout toggles.
  useIsomorphicLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    syncScrollPositions(textarea)
  }, [value, wordWrap, syncScrollPositions])

  // Re-sync highlight mirror and gutter scroll whenever the editable viewport resizes.
  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      syncScrollPositions(textarea)
    })
    observer.observe(textarea)
    return () => {
      observer.disconnect()
    }
  }, [syncScrollPositions])

  // Measure the open Find & Replace bar height so top padding clears Lines 1-2 even when narrow rows wrap.
  useEffect(() => {
    if (!findOpen) {
      setFindBarHeight(0)
      return
    }
    const bar = findBarRef.current
    if (!bar) return
    const measure = (): void => {
      const measured = Math.ceil(bar.offsetHeight || bar.getBoundingClientRect().height)
      setFindBarHeight((prev) => (prev === measured ? prev : measured))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => {
      observer.disconnect()
    }
  }, [disabled, findOpen, readOnly, showReplace])

  // Keep gutter row heights synchronized with wrapped highlight lines when wordWrap is enabled.
  useEffect(() => {
    if (!wordWrap || !lineNumbers) {
      setWrappedLineHeights(null)
      return
    }
    const highlightEl = highlightRef.current
    if (!highlightEl || typeof ResizeObserver === 'undefined') {
      return
    }

    const measure = (): void => {
      const lineNodes = highlightEl.querySelectorAll<HTMLElement>('[data-code-line]')
      if (lineNodes.length === 0) return
      const nextHeights: number[] = []
      let hasMeasuredHeight = false
      for (const node of lineNodes) {
        const height = node.offsetHeight
        if (height > 0) hasMeasuredHeight = true
        nextHeights.push(height)
      }
      if (textareaRef.current) {
        syncScrollPositions(textareaRef.current)
      }
      if (!hasMeasuredHeight) {
        setWrappedLineHeights(null)
        return
      }
      setWrappedLineHeights((prev) =>
        prev &&
        prev.length === nextHeights.length &&
        prev.every((item, idx) => item === nextHeights[idx])
          ? prev
          : nextHeights
      )
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(highlightEl)
    return () => {
      observer.disconnect()
    }
  }, [lineNumbers, syncScrollPositions, tokenizedLines, wordWrap])

  const scrollPositionIntoView = useCallback(
    (lineNumber: number, column = 1, length = 0): void => {
      const textarea = textareaRef.current
      if (!textarea) return
      const clampedLine = clamp(Math.floor(lineNumber), 1, lineCount)
      const fallbackLineHeight =
        density === 'compact' ? COMPACT_LINE_HEIGHT_PX : DEFAULT_LINE_HEIGHT_PX
      const computed = typeof window !== 'undefined' ? window.getComputedStyle(textarea) : null
      const lineHeight = Number.parseFloat(computed?.lineHeight ?? '') || fallbackLineHeight
      const padLeft =
        Number.parseFloat(computed?.paddingLeft ?? '') || (density === 'compact' ? 11 : 14)
      const padRight =
        Number.parseFloat(computed?.paddingRight ?? '') || (density === 'compact' ? 11 : 14)

      const lineStart = lineOffsets[clampedLine - 1] ?? 0
      const lineEnd =
        clampedLine < lineCount
          ? Math.max(lineStart, (lineOffsets[clampedLine] ?? value.length) - 1)
          : value.length
      const prefixEnd = clamp(lineStart + Math.max(0, Math.floor(column) - 1), lineStart, lineEnd)
      const matchEnd = clamp(prefixEnd + Math.max(0, Math.floor(length)), prefixEnd, lineEnd)
      const prefix = value.slice(lineStart, prefixEnd)
      const matchSlice = value.slice(prefixEnd, matchEnd)
      const columnX = measureTextWidthPx(prefix, textarea, safeTabSize)
      const matchWidth = measureTextWidthPx(matchSlice, textarea, safeTabSize)

      // 1. Wrap-aware vertical scroll target
      const highlightEl = highlightRef.current
      const lineEl = highlightEl?.querySelector<HTMLElement>(`[data-code-line="${clampedLine}"]`)
      let targetLineTop: number
      if (highlightEl && lineEl && lineEl.getBoundingClientRect().height > 0) {
        targetLineTop =
          lineEl.getBoundingClientRect().top -
          highlightEl.getBoundingClientRect().top +
          highlightEl.scrollTop
      } else if (lineEl && lineEl.offsetHeight > 0 && lineEl.offsetTop > 0) {
        targetLineTop = lineEl.offsetTop
      } else if (wordWrap && wrappedLineHeights && wrappedLineHeights.length > 0) {
        let offsetY = 0
        for (let i = 0; i < clampedLine - 1; i += 1) {
          const measured = wrappedLineHeights[i]
          offsetY += measured && measured > 0 ? measured : lineHeight
        }
        targetLineTop = offsetY
      } else {
        targetLineTop = (clampedLine - 1) * lineHeight
      }

      if (wordWrap && columnX > 0) {
        const contentWidth = textarea.clientWidth - padLeft - padRight
        if (contentWidth > 0 && lineEl && lineEl.offsetHeight > lineHeight * 1.5) {
          targetLineTop += Math.floor(columnX / contentWidth) * lineHeight
        }
      }

      const activeFindClearance = findOpen
        ? findBarHeight > 0
          ? findBarHeight + FIND_BAR_TOP_INSET_PX
          : showReplace && !readOnly && !disabled
            ? DEFAULT_REPLACE_CLEARANCE_PX
            : DEFAULT_FIND_CLEARANCE_PX
        : 0
      const scrollLead =
        textarea.clientHeight > 0
          ? Math.max(textarea.clientHeight / 3, activeFindClearance + 12)
          : 0
      const targetTop = Math.max(0, Math.round(targetLineTop - scrollLead))
      textarea.scrollTop = targetTop

      // 2. Horizontal scroll target when unwrapped
      if (wordWrap) {
        textarea.scrollLeft = 0
      } else if (textarea.clientWidth > 0) {
        const visibleWidth = textarea.clientWidth
        const margin = Math.min(48, Math.round(visibleWidth * 0.2))
        const targetLeft = padLeft + columnX
        const targetRight = targetLeft + matchWidth
        if (columnX === 0) {
          textarea.scrollLeft = 0
        } else if (targetLeft < textarea.scrollLeft + margin) {
          textarea.scrollLeft = Math.max(0, Math.round(targetLeft - margin))
        } else if (targetRight > textarea.scrollLeft + visibleWidth - margin) {
          textarea.scrollLeft = Math.max(0, Math.round(targetLeft - visibleWidth / 3))
        }
      } else {
        const fallbackViewportWidth = 320
        if (columnX <= fallbackViewportWidth - 48) {
          textarea.scrollLeft = 0
        } else {
          textarea.scrollLeft = Math.max(
            0,
            Math.round(padLeft + columnX - fallbackViewportWidth / 3)
          )
        }
      }

      syncScrollPositions(textarea)
    },
    [
      density,
      disabled,
      findBarHeight,
      findOpen,
      lineCount,
      lineOffsets,
      readOnly,
      safeTabSize,
      showReplace,
      syncScrollPositions,
      value,
      wordWrap,
      wrappedLineHeights
    ]
  )

  const focusAndSelectRange = useCallback(
    (start: number, end: number): void => {
      const textarea = textareaRef.current
      if (!textarea) return
      textarea.focus()
      textarea.setSelectionRange(start, end)
      const nextCaret = computeCaretState(value, start, end)
      updateCaretState(value, start, end)
      scrollPositionIntoView(nextCaret.line, nextCaret.column, Math.max(0, end - start))
    },
    [scrollPositionIntoView, updateCaretState, value]
  )

  const revealRange = useCallback(
    (lineNumber: number, column = 1, length = 0): void => {
      const clampedLine = clamp(Math.floor(lineNumber), 1, lineCount)
      const lineStart = lineOffsets[clampedLine - 1] ?? 0
      const lineEnd =
        clampedLine < lineCount
          ? Math.max(lineStart, (lineOffsets[clampedLine] ?? value.length) - 1)
          : value.length
      const safeColumn = Math.max(1, Math.floor(column))
      const start = clamp(lineStart + safeColumn - 1, lineStart, lineEnd)
      const safeLength = Math.max(0, Math.floor(length))
      const end = clamp(start + safeLength, start, value.length)
      focusAndSelectRange(start, end)
    },
    [focusAndSelectRange, lineCount, lineOffsets, value.length]
  )

  useImperativeHandle(
    editorRef,
    () => ({
      focus: () => {
        textareaRef.current?.focus()
      },
      revealRange
    }),
    [revealRange]
  )

  // Focus the requested Find or Replace input reliably after React commits FindReplaceBar mount.
  useEffect(() => {
    if (!findOpen || !findFocusRequest) return
    if (handledFindFocusTickRef.current === findFocusRequest.tick) return
    const targetEl =
      findFocusRequest.target === 'replace' && showReplace && !readOnly
        ? replaceInputRef.current
        : findInputRef.current
    if (!targetEl) return
    handledFindFocusTickRef.current = findFocusRequest.tick
    const applyFocus = (): void => {
      targetEl.focus()
      targetEl.select()
    }
    applyFocus()
    if (
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' &&
      document.activeElement !== targetEl
    ) {
      const frame = window.requestAnimationFrame(applyFocus)
      return () => {
        window.cancelAnimationFrame(frame)
      }
    }
    return undefined
  }, [findFocusRequest, findOpen, readOnly, showReplace])

  const openFindBar = useCallback(
    (withReplace: boolean): void => {
      if (disabled) return
      tabFocusEscapeRef.current = false
      const textarea = textareaRef.current
      if (textarea) {
        const selected = value.slice(textarea.selectionStart, textarea.selectionEnd)
        if (selected.length > 0 && selected.length <= 120 && !selected.includes('\n')) {
          setFindQuery(selected)
          setActiveMatchIndex(0)
        }
      }
      setFindOpen(true)
      const shouldShowReplace = withReplace && !readOnly
      setShowReplace(shouldShowReplace)
      findFocusSeqRef.current += 1
      setFindFocusRequest({
        target: shouldShowReplace ? 'replace' : 'find',
        tick: findFocusSeqRef.current
      })
    },
    [disabled, readOnly, value]
  )

  const closeFindBar = useCallback((): void => {
    setFindOpen(false)
    setFindFocusRequest(null)
    const activeMatch = findResult.matches[clampedMatchIndex]
    const textarea = textareaRef.current
    if (textarea) {
      textarea.focus()
      if (activeMatch) {
        textarea.setSelectionRange(activeMatch.start, activeMatch.end)
        updateCaretState(value, activeMatch.start, activeMatch.end)
      }
    }
  }, [clampedMatchIndex, findResult.matches, updateCaretState, value])

  const jumpToMatch = useCallback(
    (nextIdx: number): void => {
      const total = findResult.matches.length
      if (total === 0) return
      const normalizedIdx = ((nextIdx % total) + total) % total
      setActiveMatchIndex(normalizedIdx)
      const match = findResult.matches[normalizedIdx]
      if (match) {
        const pos = computeCaretState(value, match.start, match.end)
        scrollPositionIntoView(pos.line, pos.column, Math.max(0, match.end - match.start))
      }
    },
    [findResult.matches, scrollPositionIntoView, value]
  )

  const handleReplaceCurrent = useCallback((): void => {
    if (readOnly || disabled) return
    const match = findResult.matches[clampedMatchIndex]
    if (!match) return
    const { nextCode, insertedLength } = replaceSingleCodeMatch(
      value,
      match,
      replaceValue,
      findQuery,
      caseSensitive,
      useRegex
    )
    if (nextCode === value) return
    const caretAfter = match.start + insertedLength
    commitValue(nextCode, { start: caretAfter, end: caretAfter })
    const remaining = findCodeMatches(nextCode, findQuery, caseSensitive, useRegex).matches
    if (remaining.length === 0) {
      setActiveMatchIndex(0)
      return
    }
    const nextMatchIdx = remaining.findIndex((item) => item.start >= caretAfter)
    setActiveMatchIndex(nextMatchIdx >= 0 ? nextMatchIdx : 0)
  }, [
    caseSensitive,
    clampedMatchIndex,
    commitValue,
    disabled,
    findQuery,
    findResult.matches,
    readOnly,
    replaceValue,
    useRegex,
    value
  ])

  const handleReplaceAll = useCallback((): void => {
    if (readOnly || disabled || findResult.matches.length === 0) return
    const nextCode = replaceAllCodeMatches(value, findQuery, replaceValue, caseSensitive, useRegex)
    if (nextCode === value) return
    const textarea = textareaRef.current
    const savedScroll = textarea
      ? { top: textarea.scrollTop, left: textarea.scrollLeft }
      : undefined
    const clampedPos = textarea ? clamp(textarea.selectionStart, 0, nextCode.length) : 0
    commitValue(nextCode, {
      start: clampedPos,
      end: clampedPos,
      preserveScroll: savedScroll
    })
    setActiveMatchIndex(0)
  }, [
    caseSensitive,
    commitValue,
    disabled,
    findQuery,
    findResult.matches.length,
    readOnly,
    replaceValue,
    useRegex,
    value
  ])

  const handleToggleWordWrap = useCallback((): void => {
    const next = !wordWrap
    if (controlledWordWrap === undefined) {
      setUncontrolledWordWrap(next)
    }
    onWordWrapChange?.(next)
  }, [controlledWordWrap, onWordWrapChange, wordWrap])

  const handleCopy = useCallback((): void => {
    if (disabled) return
    void copyTextToClipboard(value).then((ok) => {
      if (!ok || !mountedRef.current) return
      setCopied(true)
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopied(false)
        }
      }, 1800)
    })
  }, [disabled, value])

  const handleFormat = useCallback((): void => {
    if (!onFormat || readOnly || disabled || isFormatting) return
    let result: string | void | Promise<string | void>
    try {
      result = onFormat(value)
    } catch (error) {
      // Why: synchronous host formatter failures should surface via onFormatError without crashing the editor UI.
      onFormatError?.(error)
      return
    }
    if (typeof result === 'string') {
      commitValue(result)
      return
    }
    if (isPromiseLike(result)) {
      const startVersion = editVersionRef.current
      const startValue = value
      const runId = (formatRunSeqRef.current += 1)
      setIsFormatting(true)
      void Promise.resolve(result)
        .then(
          (formatted) => {
            if (
              !mountedRef.current ||
              runId !== formatRunSeqRef.current ||
              editVersionRef.current !== startVersion ||
              lastSyncedValueRef.current !== startValue
            ) {
              return
            }
            if (typeof formatted === 'string') {
              commitValue(formatted)
            }
          },
          (error: unknown) => {
            if (!mountedRef.current) return
            onFormatError?.(error)
          }
        )
        .finally(() => {
          if (mountedRef.current && runId === formatRunSeqRef.current) {
            setIsFormatting(false)
          }
        })
    }
  }, [commitValue, disabled, isFormatting, onFormat, onFormatError, readOnly, value])

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    if (readOnly || disabled) return
    execCommandHandledChangeRef.current = true
    tabFocusEscapeRef.current = false
    const target = event.target
    const nextValue = target.value.replace(/\r\n?/g, '\n')
    editVersionRef.current += 1
    lastSyncedValueRef.current = nextValue
    if (controlledValue === undefined) {
      setUncontrolledValue(nextValue)
    }
    onValueChange?.(nextValue)
    updateCaretState(nextValue, target.selectionStart, target.selectionEnd)
    syncScrollPositions(target)
  }

  const handleTextareaSelect = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
    const target = event.currentTarget
    updateCaretState(value, target.selectionStart, target.selectionEnd)
  }

  const handleTextareaScroll = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
    syncScrollPositions(event.currentTarget)
  }

  const handleGutterWheel = (event: WheelEvent<HTMLDivElement>): void => {
    const textarea = textareaRef.current
    if (!textarea) return
    let deltaY = event.deltaY
    let deltaX = event.deltaX
    if (event.deltaMode === 1) {
      const lineHeight = density === 'compact' ? COMPACT_LINE_HEIGHT_PX : DEFAULT_LINE_HEIGHT_PX
      deltaY *= lineHeight
      deltaX *= lineHeight
    } else if (event.deltaMode === 2) {
      deltaY *= textarea.clientHeight || 240
      deltaX *= textarea.clientWidth || 320
    }
    if (deltaY === 0 && deltaX === 0) return
    textarea.scrollTop += deltaY
    textarea.scrollLeft += deltaX
    syncScrollPositions(textarea)
  }

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (disabled) return

    const mod = event.metaKey || event.ctrlKey
    const lowerKey = event.key.toLowerCase()

    if (mod && !event.altKey && lowerKey === 's') {
      event.preventDefault()
      if (!readOnly) {
        onSave?.(value)
      }
      return
    }

    if (mod && !event.altKey && lowerKey === 'f') {
      event.preventDefault()
      openFindBar(false)
      return
    }

    if (mod && !event.altKey && lowerKey === 'h') {
      event.preventDefault()
      openFindBar(true)
      return
    }

    if (event.key === 'Escape' && findOpen) {
      event.preventDefault()
      closeFindBar()
      return
    }

    // Never hijack IME composition keystrokes.
    if (isComposingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) {
      return
    }

    // Ctrl+M toggles WCAG 2.1.2 Tab-Focus mode so Tab / Shift+Tab moves focus cleanly out of the editor.
    if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && lowerKey === 'm') {
      event.preventDefault()
      tabFocusEscapeRef.current = false
      setTabFocusMode((prev) => !prev)
      return
    }

    if (readOnly) {
      return
    }

    // Pressing Escape while Find/Replace is closed arms a one-shot Tab focus exit.
    if (event.key === 'Escape' && !mod && !event.altKey && !event.shiftKey) {
      tabFocusEscapeRef.current = true
      return
    }

    const textarea = event.currentTarget
    const start = textarea.selectionStart
    const end = textarea.selectionEnd

    // Tab / Shift+Tab indent & outdent (yields to native browser focus movement when Tab-Focus is armed or active)
    if (event.key === 'Tab' && !mod && !event.altKey) {
      if (tabFocusMode || tabFocusEscapeRef.current) {
        tabFocusEscapeRef.current = false
        return
      }
      event.preventDefault()
      const edit = applyTabIndent(value, start, end, safeTabSize, event.shiftKey)
      applyProgrammaticEdit(textarea, edit)
      return
    }

    if (!isModifierKey(event.key)) {
      tabFocusEscapeRef.current = false
    }

    // Enter auto-indent & smart bracket expansion
    if (event.key === 'Enter' && !mod && !event.altKey && !event.shiftKey) {
      event.preventDefault()
      const edit = applyEnterIndent(value, start, end, safeTabSize)
      applyProgrammaticEdit(textarea, edit)
      return
    }

    // Backspace deletes empty auto-closed pairs
    if (event.key === 'Backspace' && !mod && !event.altKey && start === end && start > 0) {
      const prevChar = value[start - 1] ?? ''
      const nextChar = value[start] ?? ''
      if (AUTO_CLOSE_PAIRS[prevChar] === nextChar) {
        event.preventDefault()
        const nextValue = value.slice(0, start - 1) + value.slice(start + 1)
        applyProgrammaticEdit(textarea, {
          value: nextValue,
          start: start - 1,
          end: start - 1,
          replaceStart: start - 1,
          replaceEnd: start + 1,
          insertText: ''
        })
        return
      }
    }

    if (!mod && !event.altKey && event.key.length === 1) {
      const closePair = AUTO_CLOSE_PAIRS[event.key]

      // Wrap selected text with pairs
      if (closePair && start !== end) {
        event.preventDefault()
        const wrapped = event.key + value.slice(start, end) + closePair
        const nextValue = value.slice(0, start) + wrapped + value.slice(end)
        applyProgrammaticEdit(textarea, {
          value: nextValue,
          start: start + 1,
          end: end + 1,
          replaceStart: start,
          replaceEnd: end,
          insertText: wrapped
        })
        return
      }

      // Skip over closing character if caret sits directly before it
      if (start === end && CLOSING_PAIR_CHARS.has(event.key) && value[start] === event.key) {
        const isEscapedQuote = QUOTE_CHARS.has(event.key) && isEscapedAt(value, start)
        if (!isEscapedQuote) {
          event.preventDefault()
          textarea.setSelectionRange(start + 1, start + 1)
          updateCaretState(value, start + 1, start + 1)
          return
        }
      }

      // Auto-close pairs on collapsed selection
      if (closePair && start === end && shouldAutoClosePair(value, start, event.key)) {
        event.preventDefault()
        const inserted = event.key + closePair
        const nextValue = value.slice(0, start) + inserted + value.slice(end)
        applyProgrammaticEdit(textarea, {
          value: nextValue,
          start: start + 1,
          end: start + 1,
          replaceStart: start,
          replaceEnd: end,
          insertText: inserted
        })
      }
    }
  }

  const jumpToDiagnosticLine = useCallback(
    (lineNumber: number, column = 1): void => {
      const clampedLine = clamp(lineNumber, 1, lineCount)
      const lineStart = lineOffsets[clampedLine - 1] ?? 0
      const lineEnd =
        clampedLine < lineCount
          ? Math.max(lineStart, (lineOffsets[clampedLine] ?? value.length) - 1)
          : value.length
      const offset = clamp(lineStart + Math.max(0, column - 1), lineStart, lineEnd)
      focusAndSelectRange(offset, offset)
      setPinnedDiagnosticLine(clampedLine)
    },
    [focusAndSelectRange, lineCount, lineOffsets, value.length]
  )

  const handleCycleDiagnosticSeverity = useCallback(
    (severity: CodeEditorDiagnosticSeverity): void => {
      const list = diagnosticIndex.bySeverity[severity]
      if (list.length === 0) return
      const nextIdx = (diagnosticCycleRef.current[severity] + 1) % list.length
      diagnosticCycleRef.current[severity] = nextIdx
      const item = list[nextIdx]
      if (item) {
        jumpToDiagnosticLine(item.line, item.column ?? 1)
      }
    },
    [diagnosticIndex.bySeverity, jumpToDiagnosticLine]
  )

  const activeDiagnosticLine = pinnedDiagnosticLine ?? caret.line
  const activeLineDiagnostics = diagnosticIndex.byLine.get(activeDiagnosticLine) ?? []
  const primaryActiveDiagnostic = activeLineDiagnostics[0] ?? null

  const rootCssStyle = useMemo<CodeEditorCssStyle>(() => {
    const vars: CodeEditorCssStyle = {
      ...style,
      '--_kumi-code-tab-size': safeTabSize,
      '--_kumi-code-gutter-digits': gutterDigits
    }
    return vars
  }, [gutterDigits, safeTabSize, style])

  const findBarMode = findOpen
    ? showReplace && !readOnly && !disabled
      ? 'replace'
      : 'find'
    : undefined

  const bodyCssStyle = useMemo<CodeEditorCssStyle | undefined>(() => {
    const hasMeasuredOffset = !unstyled && findOpen && findBarHeight > 0
    if (minHeight === undefined && maxHeight === undefined && !hasMeasuredOffset) return undefined
    return {
      minHeight: typeof minHeight === 'number' ? `${minHeight}px` : minHeight,
      maxHeight: typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight,
      ...(hasMeasuredOffset
        ? { '--_kumi-code-find-offset': `${findBarHeight + FIND_BAR_TOP_INSET_PX}px` }
        : {})
    }
  }, [findBarHeight, findOpen, maxHeight, minHeight, unstyled])

  const activeMatches = findOpen && !findResult.invalidRegex ? findResult.matches : []

  return (
    <div
      {...rest}
      ref={mergedRootRef}
      role={rest.role ?? 'region'}
      aria-label={
        rest['aria-label'] ?? (rest['aria-labelledby'] ? undefined : labels.editorRegionLabel)
      }
      dir={stampedDir}
      style={rootCssStyle}
      data-slot="root"
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-language={normalizedLanguage}
      data-readonly={readOnly ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      data-wrap={wordWrap ? '' : undefined}
      data-focused={isFocused ? '' : undefined}
      data-tab-focus-mode={tabFocusMode ? '' : undefined}
      className={cx(!unstyled && 'kumi-code-editor', classNames?.root, className) || undefined}
    >
      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-code-toolbar', classNames?.toolbar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-code-toolbar-start') || undefined}>
            {toolbarStart}
            <span className={cx(!unstyled && 'kumi-code-lang-pill') || undefined}>
              {languageLabel}
            </span>
            {readOnly ? (
              <span className={cx(!unstyled && 'kumi-code-readonly-pill') || undefined}>
                {labels.readOnlyBadge}
              </span>
            ) : null}
          </div>

          <div className={cx(!unstyled && 'kumi-code-toolbar-end') || undefined}>
            <TooltipAdapter
              label={copied ? labels.copiedCode : labels.copyCode}
              disabled={disabled}
              unstyled={unstyled}
            >
              <button
                type="button"
                disabled={disabled}
                aria-label={copied ? labels.copiedCode : labels.copyCode}
                data-copied={copied ? 'true' : undefined}
                className={cx(!unstyled && 'kumi-code-toolbar-btn') || undefined}
                onClick={handleCopy}
              >
                {copied ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copied ? labels.copiedCode : labels.copyCode}</span>
              </button>
            </TooltipAdapter>

            {onFormat ? (
              <TooltipAdapter
                label={labels.formatCode}
                disabled={disabled || readOnly || isFormatting}
                unstyled={unstyled}
              >
                <button
                  type="button"
                  disabled={disabled || readOnly || isFormatting}
                  aria-label={labels.formatCode}
                  className={cx(!unstyled && 'kumi-code-toolbar-btn') || undefined}
                  onClick={handleFormat}
                >
                  <WandSparkles size={13} aria-hidden="true" />
                  <span>{labels.formatCode}</span>
                </button>
              </TooltipAdapter>
            ) : null}

            <IconButtonAdapter
              label={labels.wordWrap}
              active={wordWrap}
              aria-pressed={wordWrap}
              disabled={disabled}
              icon={<WrapText size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-icon-btn') || undefined}
              onClick={handleToggleWordWrap}
            />

            <IconButtonAdapter
              label={labels.findAndReplace}
              active={findOpen}
              aria-pressed={findOpen}
              disabled={disabled}
              icon={<Search size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-icon-btn') || undefined}
              onClick={() => {
                if (findOpen) {
                  closeFindBar()
                } else {
                  openFindBar(false)
                }
              }}
            />

            {toolbarEnd}
          </div>
        </div>
      ) : null}

      <div
        data-slot="body"
        data-find-open={findBarMode}
        style={bodyCssStyle}
        className={cx(!unstyled && 'kumi-code-body', classNames?.body) || undefined}
      >
        {findOpen ? (
          <FindReplaceBar
            query={findQuery}
            replaceValue={replaceValue}
            showReplace={showReplace}
            caseSensitive={caseSensitive}
            useRegex={useRegex}
            invalidRegex={findResult.invalidRegex}
            matchCount={findResult.matches.length}
            activeMatchIndex={clampedMatchIndex}
            readOnly={readOnly}
            disabled={disabled}
            unstyled={unstyled}
            className={classNames?.findBar}
            labels={labels}
            barRef={findBarRef}
            findInputRef={findInputRef}
            replaceInputRef={replaceInputRef}
            onQueryChange={(nextQuery) => {
              setFindQuery(nextQuery)
              setActiveMatchIndex(0)
            }}
            onReplaceValueChange={setReplaceValue}
            onToggleShowReplace={() => {
              setShowReplace((prev) => !prev)
            }}
            onToggleCaseSensitive={() => {
              setCaseSensitive((prev) => !prev)
              setActiveMatchIndex(0)
            }}
            onToggleUseRegex={() => {
              setUseRegex((prev) => !prev)
              setActiveMatchIndex(0)
            }}
            onPrevMatch={() => {
              jumpToMatch(clampedMatchIndex - 1)
            }}
            onNextMatch={() => {
              jumpToMatch(clampedMatchIndex + 1)
            }}
            onReplace={handleReplaceCurrent}
            onReplaceAll={handleReplaceAll}
            onClose={closeFindBar}
          />
        ) : null}

        {lineNumbers ? (
          <div
            ref={gutterRef}
            data-slot="gutter"
            className={cx(!unstyled && 'kumi-code-gutter', classNames?.gutter) || undefined}
            onWheel={handleGutterWheel}
          >
            <div className={cx(!unstyled && 'kumi-code-gutter-inner') || undefined}>
              {tokenizedLines.map((_, lineIdx) => {
                const lineNum = lineIdx + 1
                const isActive = lineNum === caret.line
                const lineDiags = diagnosticIndex.byLine.get(lineNum)
                const topDiag = lineDiags?.[0]
                const startingDiags = lineDiags?.filter((item) => Math.floor(item.line) === lineNum)
                const markerDiag = startingDiags?.[0]
                const measuredHeight = wrappedLineHeights?.[lineIdx]
                return (
                  <div
                    key={lineNum}
                    data-active={isActive ? 'true' : undefined}
                    data-diagnostic={topDiag?.severity}
                    style={
                      measuredHeight && measuredHeight > 0
                        ? { height: `${measuredHeight}px` }
                        : undefined
                    }
                    className={cx(!unstyled && 'kumi-code-gutter-row') || undefined}
                  >
                    {markerDiag && startingDiags ? (
                      <TooltipAdapter
                        label={startingDiags.map((item) => item.message).join(' • ')}
                        side={isRtl ? 'left' : 'inline-end'}
                        disabled={disabled}
                        unstyled={unstyled}
                      >
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={labels.diagnosticSummary(
                            lineNum,
                            markerDiag.severity,
                            markerDiag.message
                          )}
                          data-severity={markerDiag.severity}
                          className={cx(!unstyled && 'kumi-code-diag-marker') || undefined}
                          onMouseDown={(event) => {
                            event.preventDefault()
                          }}
                          onClick={() => {
                            if (!disabled) {
                              jumpToDiagnosticLine(lineNum, markerDiag.column ?? 1)
                            }
                          }}
                        >
                          <span
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-code-diag-dot') || undefined}
                          />
                        </button>
                      </TooltipAdapter>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-code-diag-spacer') || undefined}
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-code-line-num') || undefined}
                    >
                      {lineNum}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        <div
          data-slot="editor"
          dir="ltr"
          className={cx(!unstyled && 'kumi-code-stage', classNames?.editor) || undefined}
        >
          <pre
            ref={highlightRef}
            dir="ltr"
            aria-hidden="true"
            data-slot="highlight"
            className={cx(!unstyled && 'kumi-code-highlight', classNames?.highlight) || undefined}
          >
            <code className={cx(!unstyled && 'kumi-code-code') || undefined}>
              {tokenizedLines.map((tokens, lineIdx) => {
                const lineNum = lineIdx + 1
                const lineStartOffset = lineOffsets[lineIdx] ?? 0
                const lineDiags = diagnosticIndex.byLine.get(lineNum)
                const topDiag = lineDiags?.[0]
                const isActive = lineNum === caret.line
                const segments = buildLineSegments(
                  tokens,
                  lineNum,
                  lineStartOffset,
                  activeMatches,
                  clampedMatchIndex,
                  lineDiags
                )

                return (
                  <span
                    key={lineNum}
                    data-code-line={lineNum}
                    data-active={isActive ? 'true' : undefined}
                    data-diagnostic={topDiag?.severity}
                    className={cx(!unstyled && 'kumi-code-line') || undefined}
                  >
                    {segments.length === 0
                      ? '\u200B'
                      : segments.map((seg, segIdx) => {
                          const tokClass =
                            !unstyled && seg.type !== 'plain'
                              ? `kumi-code-tok-${seg.type}`
                              : undefined
                          const diagClass =
                            !unstyled && seg.diagnosticSeverity
                              ? `kumi-code-squiggle-${seg.diagnosticSeverity}`
                              : undefined

                          if (seg.matchState !== 'none') {
                            return (
                              <mark
                                key={segIdx}
                                data-active-match={seg.matchState === 'active' ? 'true' : undefined}
                                className={
                                  cx(!unstyled && 'kumi-code-find-match', tokClass, diagClass) ||
                                  undefined
                                }
                              >
                                {seg.value}
                              </mark>
                            )
                          }
                          if (!tokClass && !diagClass) {
                            return <Fragment key={segIdx}>{seg.value}</Fragment>
                          }
                          return (
                            <span key={segIdx} className={cx(tokClass, diagClass) || undefined}>
                              {seg.value}
                            </span>
                          )
                        })}
                  </span>
                )
              })}
            </code>
          </pre>

          <textarea
            ref={textareaRef}
            id={resolvedTextareaId}
            dir="ltr"
            value={value}
            readOnly={readOnly}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={ariaLabel ?? labels.editorInputLabel}
            aria-multiline="true"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap={wordWrap ? 'soft' : 'off'}
            data-slot="textarea"
            data-tab-focus-mode={tabFocusMode ? '' : undefined}
            className={cx(!unstyled && 'kumi-code-textarea', classNames?.textarea) || undefined}
            onChange={handleTextareaChange}
            onKeyDown={handleTextareaKeyDown}
            onSelect={handleTextareaSelect}
            onScroll={handleTextareaScroll}
            onMouseDown={() => {
              tabFocusEscapeRef.current = false
            }}
            onFocus={() => {
              setIsFocused(true)
            }}
            onBlur={() => {
              tabFocusEscapeRef.current = false
              setIsFocused(false)
            }}
            onCompositionStart={() => {
              isComposingRef.current = true
            }}
            onCompositionEnd={(event) => {
              isComposingRef.current = false
              updateCaretState(
                event.currentTarget.value.replace(/\r\n?/g, '\n'),
                event.currentTarget.selectionStart,
                event.currentTarget.selectionEnd
              )
            }}
          />
        </div>
      </div>

      {primaryActiveDiagnostic ? (
        <div
          role="status"
          aria-live="polite"
          data-slot="diagnostic-banner"
          data-severity={primaryActiveDiagnostic.severity}
          className={
            cx(!unstyled && 'kumi-code-diagnostic-banner', classNames?.diagnosticBanner) ||
            undefined
          }
        >
          <span className={cx(!unstyled && 'kumi-code-diagnostic-icon') || undefined}>
            {renderSeverityIcon(primaryActiveDiagnostic.severity)}
          </span>
          <span className={cx(!unstyled && 'kumi-code-diagnostic-loc') || undefined}>
            {labels.diagnosticLocation(
              primaryActiveDiagnostic.line,
              primaryActiveDiagnostic.column,
              primaryActiveDiagnostic.endLine
            )}
          </span>
          {primaryActiveDiagnostic.source ? (
            <span className={cx(!unstyled && 'kumi-code-diagnostic-source') || undefined}>
              {primaryActiveDiagnostic.source}
            </span>
          ) : null}
          <span className={cx(!unstyled && 'kumi-code-diagnostic-msg') || undefined}>
            {primaryActiveDiagnostic.message}
          </span>
          {activeLineDiagnostics.length > 1 ? (
            <span className={cx(!unstyled && 'kumi-code-diagnostic-more') || undefined}>
              {`+${activeLineDiagnostics.length - 1}`}
            </span>
          ) : null}
        </div>
      ) : null}

      {statusBar ? (
        <div
          role="group"
          aria-label={labels.statusBarLabel}
          data-slot="status-bar"
          className={cx(!unstyled && 'kumi-code-status-bar', classNames?.statusBar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-code-status-start') || undefined}>
            <span className={cx(!unstyled && 'kumi-code-status-item') || undefined}>
              {labels.lineColumn(caret.line, caret.column)}
            </span>
            {caret.selectionLength > 0 ? (
              <span className={cx(!unstyled && 'kumi-code-status-muted') || undefined}>
                {labels.selectionCount(caret.selectionLength, caret.selectedLines)}
              </span>
            ) : null}

            {diagnosticIndex.counts.error > 0 ? (
              <button
                type="button"
                disabled={disabled}
                data-severity="error"
                className={cx(!unstyled && 'kumi-code-status-diag-btn') || undefined}
                onClick={() => {
                  handleCycleDiagnosticSeverity('error')
                }}
              >
                <AlertCircle size={12} aria-hidden="true" />
                <span>{labels.errorsCount(diagnosticIndex.counts.error)}</span>
              </button>
            ) : null}
            {diagnosticIndex.counts.warning > 0 ? (
              <button
                type="button"
                disabled={disabled}
                data-severity="warning"
                className={cx(!unstyled && 'kumi-code-status-diag-btn') || undefined}
                onClick={() => {
                  handleCycleDiagnosticSeverity('warning')
                }}
              >
                <AlertTriangle size={12} aria-hidden="true" />
                <span>{labels.warningsCount(diagnosticIndex.counts.warning)}</span>
              </button>
            ) : null}
            {diagnosticIndex.counts.info > 0 ? (
              <button
                type="button"
                disabled={disabled}
                data-severity="info"
                className={cx(!unstyled && 'kumi-code-status-diag-btn') || undefined}
                onClick={() => {
                  handleCycleDiagnosticSeverity('info')
                }}
              >
                <Info size={12} aria-hidden="true" />
                <span>{labels.infosCount(diagnosticIndex.counts.info)}</span>
              </button>
            ) : null}
          </div>

          <div className={cx(!unstyled && 'kumi-code-status-end') || undefined}>
            <span className={cx(!unstyled && 'kumi-code-status-item') || undefined}>
              {labels.spaces(safeTabSize)}
            </span>
            <span className={cx(!unstyled && 'kumi-code-status-item') || undefined}>
              {languageLabel}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function renderSeverityIcon(severity: CodeEditorDiagnosticSeverity): ReactNode {
  if (severity === 'error') return <AlertCircle size={13} aria-hidden="true" />
  if (severity === 'warning') return <AlertTriangle size={13} aria-hidden="true" />
  return <Info size={13} aria-hidden="true" />
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  )
}

function expandTabs(text: string, tabSize: number): string {
  if (!text.includes('\t')) return text
  let out = ''
  let col = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? ''
    if (ch === '\t') {
      const spaces = tabSize - (col % tabSize)
      out += ' '.repeat(spaces)
      col += spaces
    } else {
      out += ch
      col += 1
    }
  }
  return out
}

function measureTextWidthPx(text: string, textarea: HTMLTextAreaElement, tabSize: number): number {
  if (text.length === 0) return 0
  const expanded = expandTabs(text, tabSize)
  const computed = typeof window !== 'undefined' ? window.getComputedStyle(textarea) : null
  const fontSize = Number.parseFloat(computed?.fontSize ?? '') || 13
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const fontFamily = computed?.fontFamily || 'monospace'
        ctx.font = `${fontSize}px ${fontFamily}`
        const measured = ctx.measureText(expanded).width
        if (measured > 0) return measured
      }
    } catch {
      // Why: jsdom or headless environments without canvas 2D support fall back to monospace character-width estimation.
    }
  }
  return expanded.length * fontSize * 0.6
}

function computeLineStartOffsets(code: string): readonly number[] {
  const offsets: number[] = [0]
  for (let i = 0; i < code.length; i += 1) {
    if (code[i] === '\n') {
      offsets.push(i + 1)
    }
  }
  return offsets
}

function computeCaretState(code: string, selStart: number, selEnd: number): CaretState {
  const safeStart = clamp(selStart, 0, code.length)
  const safeEnd = clamp(selEnd, safeStart, code.length)
  let line = 1
  let lastNewline = -1
  for (let i = 0; i < safeStart; i += 1) {
    if (code[i] === '\n') {
      line += 1
      lastNewline = i
    }
  }
  const column = safeStart - lastNewline
  const selectionLength = safeEnd - safeStart
  let selectedLines = 1
  if (selectionLength > 0) {
    for (let i = safeStart; i < safeEnd; i += 1) {
      if (code[i] === '\n') {
        selectedLines += 1
      }
    }
  }
  return { line, column, selectionLength, selectedLines }
}

interface DiagnosticIndex {
  readonly byLine: ReadonlyMap<number, readonly CodeEditorDiagnostic[]>
  readonly bySeverity: Readonly<
    Record<CodeEditorDiagnosticSeverity, readonly CodeEditorDiagnostic[]>
  >
  readonly counts: Readonly<Record<CodeEditorDiagnosticSeverity, number>>
}

function buildDiagnosticIndex(
  diagnostics: readonly CodeEditorDiagnostic[] | undefined,
  lineCount: number
): DiagnosticIndex {
  const byLine = new Map<number, CodeEditorDiagnostic[]>()
  const bySeverity: Record<CodeEditorDiagnosticSeverity, CodeEditorDiagnostic[]> = {
    error: [],
    warning: [],
    info: []
  }

  if (diagnostics) {
    const maxLine = Math.max(1, lineCount)
    for (const diag of diagnostics) {
      if (diag.line < 1) continue
      bySeverity[diag.severity].push(diag)
      const startLine = Math.floor(diag.line)
      const rawEndLine = diag.endLine !== undefined ? Math.floor(diag.endLine) : startLine
      const endLine = clamp(
        Math.max(startLine, rawEndLine),
        startLine,
        Math.max(startLine, maxLine)
      )
      for (let ln = startLine; ln <= endLine; ln += 1) {
        const existing = byLine.get(ln)
        if (existing) {
          existing.push(diag)
        } else {
          byLine.set(ln, [diag])
        }
      }
    }
    for (const items of byLine.values()) {
      items.sort((a, b) => SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity])
    }
  }

  return {
    byLine,
    bySeverity,
    counts: {
      error: bySeverity.error.length,
      warning: bySeverity.warning.length,
      info: bySeverity.info.length
    }
  }
}

function buildLineSegments(
  tokens: readonly CodeToken[],
  lineNum: number,
  lineStartOffset: number,
  matches: readonly CodeSearchMatch[],
  activeMatchIndex: number,
  lineDiagnostics?: readonly CodeEditorDiagnostic[]
): readonly HighlightSegment[] {
  if (tokens.length === 0) return []

  const lineText = tokens.map((t) => t.value).join('')
  const lineEndOffset = lineStartOffset + lineText.length

  // Collect find matches overlapping this line
  const overlappingMatches: Array<{ start: number; end: number; active: boolean }> = []
  for (let idx = 0; idx < matches.length; idx += 1) {
    const match = matches[idx]
    if (!match) continue
    if (match.end <= lineStartOffset) continue
    if (match.start >= lineEndOffset) break
    overlappingMatches.push({
      start: Math.max(0, match.start - lineStartOffset),
      end: Math.min(lineText.length, match.end - lineStartOffset),
      active: idx === activeMatchIndex
    })
  }

  // Collect diagnostic squiggle ranges (0-based line column offsets), supporting multi-line endLine spans
  const diagRanges: Array<{ start: number; end: number; severity: CodeEditorDiagnosticSeverity }> =
    []
  if (lineDiagnostics && lineDiagnostics.length > 0 && lineText.length > 0) {
    const leadingWs = lineText.match(/^[ \t]*/)?.[0]?.length ?? 0
    const contentStart = leadingWs < lineText.length ? leadingWs : 0
    for (const diag of lineDiagnostics) {
      const startLine = Math.floor(diag.line)
      const endLine =
        diag.endLine !== undefined ? Math.max(startLine, Math.floor(diag.endLine)) : startLine

      if (startLine === endLine) {
        if (diag.column !== undefined) {
          const startCol = clamp(diag.column - 1, 0, Math.max(0, lineText.length - 1))
          const endCol =
            diag.endColumn !== undefined
              ? clamp(diag.endColumn - 1, startCol + 1, lineText.length)
              : lineText.length
          diagRanges.push({ start: startCol, end: endCol, severity: diag.severity })
        } else {
          diagRanges.push({ start: contentStart, end: lineText.length, severity: diag.severity })
        }
      } else if (lineNum === startLine) {
        const startCol =
          diag.column !== undefined
            ? clamp(diag.column - 1, 0, Math.max(0, lineText.length - 1))
            : contentStart
        diagRanges.push({ start: startCol, end: lineText.length, severity: diag.severity })
      } else if (lineNum === endLine) {
        const endCol =
          diag.endColumn !== undefined
            ? clamp(diag.endColumn - 1, 1, lineText.length)
            : lineText.length
        const startCol = leadingWs < endCol ? leadingWs : 0
        diagRanges.push({ start: startCol, end: endCol, severity: diag.severity })
      } else {
        diagRanges.push({ start: contentStart, end: lineText.length, severity: diag.severity })
      }
    }
  }

  // Fast path: no matches and no diagnostics on this line
  if (overlappingMatches.length === 0 && diagRanges.length === 0) {
    return tokens.map((token) => ({
      type: token.type,
      value: token.value,
      matchState: 'none',
      diagnosticSeverity: null
    }))
  }

  const segments: HighlightSegment[] = []
  let cursor = 0

  for (const token of tokens) {
    const tokStart = cursor
    const tokEnd = cursor + token.value.length
    cursor = tokEnd

    // Collect split points strictly inside [tokStart, tokEnd]
    const cutSet = new Set<number>([tokStart, tokEnd])
    for (const match of overlappingMatches) {
      if (match.start > tokStart && match.start < tokEnd) cutSet.add(match.start)
      if (match.end > tokStart && match.end < tokEnd) cutSet.add(match.end)
    }
    for (const diag of diagRanges) {
      if (diag.start > tokStart && diag.start < tokEnd) cutSet.add(diag.start)
      if (diag.end > tokStart && diag.end < tokEnd) cutSet.add(diag.end)
    }

    const cuts = Array.from(cutSet).toSorted((a, b) => a - b)
    for (let c = 0; c < cuts.length - 1; c += 1) {
      const segStart = cuts[c] ?? tokStart
      const segEnd = cuts[c + 1] ?? tokEnd
      if (segEnd <= segStart) continue

      let matchState: 'none' | 'match' | 'active' = 'none'
      for (const match of overlappingMatches) {
        if (segStart < match.end && segEnd > match.start) {
          matchState = match.active ? 'active' : matchState === 'active' ? 'active' : 'match'
        }
      }

      let diagnosticSeverity: CodeEditorDiagnosticSeverity | null = null
      for (const diag of diagRanges) {
        if (segStart < diag.end && segEnd > diag.start) {
          if (
            diagnosticSeverity === null ||
            SEVERITY_PRIORITY[diag.severity] > SEVERITY_PRIORITY[diagnosticSeverity]
          ) {
            diagnosticSeverity = diag.severity
          }
        }
      }

      segments.push({
        type: token.type,
        value: token.value.slice(segStart - tokStart, segEnd - tokStart),
        matchState,
        diagnosticSeverity
      })
    }
  }

  return segments
}

interface TextEditResult {
  readonly value: string
  readonly start: number
  readonly end: number
  readonly replaceStart: number
  readonly replaceEnd: number
  readonly insertText: string
}

function isModifierKey(key: string): boolean {
  return key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta'
}

function applyTabIndent(
  code: string,
  start: number,
  end: number,
  tabSize: number,
  outdent: boolean
): TextEditResult {
  const indentUnit = ' '.repeat(tabSize)
  const selected = code.slice(start, end)
  const isMultiLine = selected.includes('\n')

  // Collapsed caret + Tab -> insert spaces at caret
  if (!outdent && start === end) {
    return {
      value: code.slice(0, start) + indentUnit + code.slice(end),
      start: start + indentUnit.length,
      end: start + indentUnit.length,
      replaceStart: start,
      replaceEnd: end,
      insertText: indentUnit
    }
  }

  // Single-line partial selection + Tab -> replace selection with indentUnit unless full line selected
  if (!outdent && !isMultiLine) {
    const lineStart = code.lastIndexOf('\n', start - 1) + 1
    const nextNewline = code.indexOf('\n', end)
    const lineEnd = nextNewline < 0 ? code.length : nextNewline
    if (start > lineStart || end < lineEnd) {
      return {
        value: code.slice(0, start) + indentUnit + code.slice(end),
        start: start + indentUnit.length,
        end: start + indentUnit.length,
        replaceStart: start,
        replaceEnd: end,
        insertText: indentUnit
      }
    }
  }

  // Line-based indent/outdent (multi-line selection, Shift+Tab, or full-line Tab)
  const firstLineStart = code.lastIndexOf('\n', start - 1) + 1
  const effectiveEnd = isMultiLine && end > start && code[end - 1] === '\n' ? end - 1 : end
  const afterLastNewline = code.indexOf('\n', effectiveEnd)
  const blockEnd = afterLastNewline < 0 ? code.length : afterLastNewline

  const block = code.slice(firstLineStart, blockEnd)
  const lines = block.split('\n')

  let firstLineDelta = 0
  let totalDelta = 0

  const nextLines = lines.map((line, index) => {
    if (!outdent) {
      if (index === 0) firstLineDelta = indentUnit.length
      totalDelta += indentUnit.length
      return indentUnit + line
    }
    let removed = 0
    if (line.startsWith('\t')) {
      removed = 1
    } else {
      while (removed < tabSize && line[removed] === ' ') {
        removed += 1
      }
    }
    if (index === 0) firstLineDelta = -removed
    totalDelta -= removed
    return line.slice(removed)
  })

  const replacement = nextLines.join('\n')
  const nextValue = code.slice(0, firstLineStart) + replacement + code.slice(blockEnd)

  if (start === end) {
    const nextCaret = Math.max(firstLineStart, start + firstLineDelta)
    return {
      value: nextValue,
      start: nextCaret,
      end: nextCaret,
      replaceStart: firstLineStart,
      replaceEnd: blockEnd,
      insertText: replacement
    }
  }

  const nextStart =
    firstLineDelta >= 0
      ? start === firstLineStart
        ? firstLineStart
        : start + firstLineDelta
      : Math.max(firstLineStart, start + firstLineDelta)
  const nextEnd = Math.max(nextStart, end + totalDelta)
  return {
    value: nextValue,
    start: nextStart,
    end: nextEnd,
    replaceStart: firstLineStart,
    replaceEnd: blockEnd,
    insertText: replacement
  }
}

function applyEnterIndent(
  code: string,
  start: number,
  end: number,
  tabSize: number
): TextEditResult {
  const indentUnit = ' '.repeat(tabSize)
  const lineStart = code.lastIndexOf('\n', start - 1) + 1
  const beforeCaretRaw = code.slice(lineStart, start)
  const baseIndent = beforeCaretRaw.match(/^[ \t]*/)?.[0] ?? ''
  const beforeTrimmed = beforeCaretRaw.trimEnd()
  const lastNonSpace = beforeTrimmed[beforeTrimmed.length - 1] ?? ''

  const nextNewline = code.indexOf('\n', end)
  const afterOnLine = code.slice(end, nextNewline < 0 ? code.length : nextNewline)
  const firstAfterTrimmed = afterOnLine.trimStart()[0] ?? ''

  // Smart expansion between matching empty delimiters (e.g. `{|}` -> `{\n  |\n}`)
  if (
    MATCHING_BLOCK_CLOSERS[lastNonSpace] === firstAfterTrimmed &&
    firstAfterTrimmed.length > 0 &&
    afterOnLine.startsWith(firstAfterTrimmed)
  ) {
    const middleIndent = baseIndent + indentUnit
    const insertion = `\n${middleIndent}\n${baseIndent}`
    const nextValue = code.slice(0, start) + insertion + code.slice(end)
    const caretPos = start + 1 + middleIndent.length
    return {
      value: nextValue,
      start: caretPos,
      end: caretPos,
      replaceStart: start,
      replaceEnd: end,
      insertText: insertion
    }
  }

  const extraIndent = AUTO_INDENT_OPENERS.has(lastNonSpace) ? indentUnit : ''
  const insertion = `\n${baseIndent}${extraIndent}`
  const nextValue = code.slice(0, start) + insertion + code.slice(end)
  const caretPos = start + insertion.length
  return {
    value: nextValue,
    start: caretPos,
    end: caretPos,
    replaceStart: start,
    replaceEnd: end,
    insertText: insertion
  }
}

function isWordChar(ch: string): boolean {
  if (ch.length === 0) return false
  const c = ch.charCodeAt(0)
  return (
    (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
  )
}

function isEscapedAt(code: string, index: number): boolean {
  let backslashes = 0
  let i = index - 1
  while (i >= 0 && code[i] === '\\') {
    backslashes += 1
    i -= 1
  }
  return backslashes % 2 === 1
}

function shouldAutoClosePair(code: string, caret: number, openChar: string): boolean {
  const prevChar = caret > 0 ? (code[caret - 1] ?? '') : ''
  const nextChar = code[caret] ?? ''

  if (QUOTE_CHARS.has(openChar)) {
    if (isEscapedAt(code, caret)) return false
    if (isWordChar(prevChar)) return false
    if (isWordChar(nextChar)) return false
    return true
  }

  if (nextChar.length === 0) return true
  return (
    nextChar === ' ' ||
    nextChar === '\t' ||
    nextChar === '\n' ||
    nextChar === ')' ||
    nextChar === ']' ||
    nextChar === '}' ||
    nextChar === ',' ||
    nextChar === ';' ||
    nextChar === ':'
  )
}
