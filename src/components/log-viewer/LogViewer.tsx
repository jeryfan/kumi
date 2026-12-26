// Virtualized structured LogViewer component with level filters, search match jumping, auto-follow tail, and expandable JSON details (L2 viewers).
import {
  ArrowDown,
  ArrowDownToLine,
  CaseSensitive,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Search,
  Trash2,
  WrapText,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import {
  copyTextToClipboard,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  ALL_LOG_LEVELS,
  buildRowOffsets,
  computeLogVirtualWindow,
  countEntriesByLevel,
  filterLogEntries,
  findBaseTimestampMs,
  formatDetailsPayload,
  formatDurationMs,
  formatLogTimestamp,
  serializeLogEntries,
  serializeLogEntry,
  splitHighlightSegments,
  TIMESTAMP_FORMATS
} from './logUtils.js'
import {
  DEFAULT_LOG_VIEWER_LABELS,
  type LogEntry,
  type LogLevel,
  type LogTimestampFormat,
  type LogViewerLabels,
  type LogViewerProps
} from './types.js'

const DEFAULT_ROW_HEIGHT = 28
const COMPACT_ROW_HEIGHT = 24
const FOLLOW_BOTTOM_THRESHOLD_PX = 36
const INTERACTIVE_ROW_CHILD_SELECTOR =
  'button, a[href], input, textarea, select, [role="button"], [contenteditable="true"]'

export function LogViewer<TData = unknown>(props: LogViewerProps<TData>): ReactNode {
  const {
    entries,
    levels: controlledLevels,
    defaultLevels = [],
    onLevelsChange,
    searchQuery: controlledSearch,
    defaultSearchQuery = '',
    onSearchQueryChange,
    caseSensitive: controlledCase,
    defaultCaseSensitive = false,
    onCaseSensitiveChange,
    wrapLines: controlledWrap,
    defaultWrapLines = false,
    onWrapLinesChange,
    timestampFormat: controlledTsFormat,
    defaultTimestampFormat = 'time',
    onTimestampFormatChange,
    follow: controlledFollow,
    defaultFollow = true,
    onFollowChange,
    expandedIds: controlledExpanded,
    defaultExpandedIds = [],
    onExpandedIdsChange,
    showLineNumbers = true,
    toolbar = true,
    toolbarStart,
    toolbarEnd,
    onClear,
    onDownload,
    onCopyEntry,
    onEntryClick,
    renderEntryDetails,
    virtualizeThreshold = 80,
    density: densityProp,
    unstyled = false,
    classNames,
    labels: labelOverrides,
    className,
    ref,
    ...rest
  } = props

  const kumi = useKumi()
  const density = densityProp ?? kumi.density
  const effectiveDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : kumi.dir
  const baseRowHeight = density === 'compact' ? COMPACT_ROW_HEIGHT : DEFAULT_ROW_HEIGHT
  const sanitizedBaseId = sanitizeDomId('kumi-log', useId())

  const labels = useMemo<LogViewerLabels>(
    () => ({
      ...DEFAULT_LOG_VIEWER_LABELS,
      ...labelOverrides,
      levelLabels: {
        ...DEFAULT_LOG_VIEWER_LABELS.levelLabels,
        ...labelOverrides?.levelLabels
      },
      levelShortLabels: {
        ...DEFAULT_LOG_VIEWER_LABELS.levelShortLabels,
        ...labelOverrides?.levelShortLabels
      }
    }),
    [labelOverrides]
  )

  const [uncontrolledLevels, setUncontrolledLevels] = useState<readonly LogLevel[]>(defaultLevels)
  const activeLevels = controlledLevels ?? uncontrolledLevels
  const activeLevelSet = useMemo(() => new Set(activeLevels), [activeLevels])

  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const searchQuery = controlledSearch ?? uncontrolledSearch

  const [uncontrolledCase, setUncontrolledCase] = useState(defaultCaseSensitive)
  const caseSensitive = controlledCase ?? uncontrolledCase

  const [uncontrolledWrap, setUncontrolledWrap] = useState(defaultWrapLines)
  const wrapLines = controlledWrap ?? uncontrolledWrap

  const [uncontrolledTsFormat, setUncontrolledTsFormat] =
    useState<LogTimestampFormat>(defaultTimestampFormat)
  const timestampFormat = controlledTsFormat ?? uncontrolledTsFormat

  const [uncontrolledFollow, setUncontrolledFollow] = useState(defaultFollow)
  const isFollowing = controlledFollow ?? uncontrolledFollow

  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState<readonly string[]>(defaultExpandedIds)
  const expandedIds = controlledExpanded ?? uncontrolledExpanded
  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds])

  const [activeMatchIndex, setActiveMatchIndex] = useState(0)
  const [activeRowId, setActiveRowId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(320)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [maxRowWidth, setMaxRowWidth] = useState(0)
  const [measureVersion, setMeasureVersion] = useState(0)
  const [announcement, setAnnouncement] = useState('')

  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const rowElMapRef = useRef(new Map<string, HTMLDivElement>())
  const rowNodeToIdRef = useRef(new WeakMap<Element, string>())
  const rowObserverRef = useRef<ResizeObserver | null>(null)
  const measuredHeightsRef = useRef(new Map<string, number>())
  const maxRowWidthOwnerRef = useRef<{
    readonly id: string
    readonly entry: LogEntry<TData>
  } | null>(null)
  const prevEntriesSnapshotRef = useRef<{
    readonly length: number
    readonly last: LogEntry<TData> | null
  }>({
    length: entries.length,
    last: entries.length > 0 ? (entries[entries.length - 1] ?? null) : null
  })
  const liveEntriesRef = useRef<readonly LogEntry<TData>[]>(entries)
  const liveEntryLineMapRef = useRef<ReadonlyMap<string, number>>(new Map())
  const prevExpandedSetRef = useRef<ReadonlySet<string>>(expandedSet)
  const prevTailIdRef = useRef<string | null>(null)
  const prevEntriesLenRef = useRef(entries.length)
  const isInitialMountRef = useRef(true)
  const pauseReasonRef = useRef<'none' | 'explicit' | 'scroll'>(isFollowing ? 'none' : 'explicit')
  const hasScrolledUpSincePauseRef = useRef(false)
  const programmaticScrollRef = useRef(false)
  const programmaticRafRef = useRef<number | null>(null)
  const prevScrollTopRef = useRef(0)
  const pendingFocusIdRef = useRef<string | null>(null)
  const hasSteppedMatchRef = useRef(false)
  const mountedRef = useRef(true)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyAllTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastAnnouncementRef = useRef('')

  const announce = useCallback((message: string) => {
    const next = message === lastAnnouncementRef.current ? `${message}\u200B` : message
    lastAnnouncementRef.current = next
    setAnnouncement(next)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      if (copyAllTimerRef.current) clearTimeout(copyAllTimerRef.current)
      if (programmaticRafRef.current !== null) cancelAnimationFrame(programmaticRafRef.current)
    }
  }, [])

  const levelCounts = useMemo(() => countEntriesByLevel(entries), [entries])
  const baseTimestampMs = useMemo(() => findBaseTimestampMs(entries), [entries])
  const entryLineMap = useMemo(() => {
    const map = new Map<string, number>()
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]
      if (entry && !map.has(entry.id)) {
        map.set(entry.id, i + 1)
      }
    }
    return map
  }, [entries])

  const filteredEntries = useMemo(
    () => filterLogEntries(entries, activeLevels, searchQuery, caseSensitive),
    [activeLevels, caseSensitive, entries, searchQuery]
  )

  const allLevelsSelected =
    activeLevels.length === 0 || activeLevels.length === ALL_LOG_LEVELS.length
  const isFiltering = !allLevelsSelected || searchQuery.trim().length > 0
  const hasSearch = searchQuery.trim().length > 0
  const isVirtualized = filteredEntries.length >= virtualizeThreshold

  const safeActiveMatchIndex =
    hasSearch && filteredEntries.length > 0
      ? ((activeMatchIndex % filteredEntries.length) + filteredEntries.length) %
        filteredEntries.length
      : -1

  const resolvedActiveRowId = useMemo(() => {
    if (filteredEntries.length === 0) return null
    if (activeRowId && filteredEntries.some((item) => item.id === activeRowId)) {
      return activeRowId
    }
    return filteredEntries[0]?.id ?? null
  }, [activeRowId, filteredEntries])

  const offsets = useMemo(() => {
    void measureVersion
    if (!isVirtualized) return new Float64Array(0)
    return buildRowOffsets(filteredEntries.length, (index) => {
      const entry = filteredEntries[index]
      if (!entry) return baseRowHeight
      const measured = measuredHeightsRef.current.get(entry.id)
      if (measured !== undefined && measured > 0) return measured
      return expandedSet.has(entry.id) ? baseRowHeight + 120 : baseRowHeight
    })
  }, [baseRowHeight, expandedSet, filteredEntries, isVirtualized, measureVersion])

  const virtualWindow = useMemo(() => {
    if (!isVirtualized) {
      return {
        startIndex: 0,
        endIndex: filteredEntries.length - 1,
        totalHeight: 0
      }
    }
    return computeLogVirtualWindow(offsets, filteredEntries.length, scrollTop, viewportHeight, 10)
  }, [filteredEntries.length, isVirtualized, offsets, scrollTop, viewportHeight])

  // Reset match stepping, stale unread count, and horizontal width when filter inputs change.
  const filterKey = `${searchQuery}\0${caseSensitive ? '1' : '0'}\0${activeLevels.join(',')}`
  const prevFilterKeyRef = useRef(filterKey)
  useIsomorphicLayoutEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey
      setActiveMatchIndex(0)
      setUnreadCount(0)
      maxRowWidthOwnerRef.current = null
      setMaxRowWidth(0)
      hasSteppedMatchRef.current = false
    }
  }, [filterKey])

  // Sync controlled follow prop transitions so host-driven pause is treated as explicit.
  useIsomorphicLayoutEffect(() => {
    if (controlledFollow === true) {
      pauseReasonRef.current = 'none'
      hasScrolledUpSincePauseRef.current = false
    } else if (controlledFollow === false && pauseReasonRef.current === 'none') {
      pauseReasonRef.current = 'explicit'
      hasScrolledUpSincePauseRef.current = false
    }
  }, [controlledFollow])

  // Shared ResizeObserver for dynamic row height + unwrapped width measurements without sync reflow churn.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((observed) => {
      let heightChanged = false
      let widest = 0
      let widestId: string | null = null
      for (const item of observed) {
        const id = rowNodeToIdRef.current.get(item.target)
        if (!id) continue
        const h = item.borderBoxSize?.[0]?.blockSize ?? item.contentRect.height
        if (h > 0) {
          const prev = measuredHeightsRef.current.get(id)
          if (prev === undefined || Math.abs(prev - h) > 0.75) {
            measuredHeightsRef.current.set(id, h)
            heightChanged = true
          }
        }
        const sw = item.target.scrollWidth
        if (sw > widest) {
          widest = sw
          widestId = id
        }
      }
      if (heightChanged) {
        setMeasureVersion((v) => v + 1)
      }
      if (widest > 0 && widestId !== null) {
        setMaxRowWidth((prev) => {
          if (widest > prev) {
            const lineNum = liveEntryLineMapRef.current.get(widestId)
            const ownerEntry =
              lineNum !== undefined ? liveEntriesRef.current[lineNum - 1] : undefined
            maxRowWidthOwnerRef.current = ownerEntry ? { id: widestId, entry: ownerEntry } : null
            return widest
          }
          return prev
        })
      }
    })
    rowObserverRef.current = observer
    for (const node of rowElMapRef.current.values()) {
      observer.observe(node)
    }
    return () => {
      observer.disconnect()
      rowObserverRef.current = null
    }
  }, [])

  // Reactively invalidate height cache on wrapLines / density / width changes and prune removed IDs.
  useIsomorphicLayoutEffect(() => {
    measuredHeightsRef.current.clear()
    maxRowWidthOwnerRef.current = null
    setMaxRowWidth(0)
    setMeasureVersion((v) => v + 1)
  }, [density, wrapLines, wrapLines ? viewportWidth : 0])

  useIsomorphicLayoutEffect(() => {
    const prev = prevExpandedSetRef.current
    if (prev === expandedSet) return
    let changed = false
    for (const id of prev) {
      if (!expandedSet.has(id)) {
        measuredHeightsRef.current.delete(id)
        changed = true
      }
    }
    for (const id of expandedSet) {
      if (!prev.has(id)) {
        measuredHeightsRef.current.delete(id)
        changed = true
      }
    }
    prevExpandedSetRef.current = expandedSet
    if (changed) {
      setMeasureVersion((v) => v + 1)
    }
  }, [expandedSet])

  // Sync live entry refs and reset maxRowWidth when entries shrink, replace dataset identity, or evict the widest row.
  useIsomorphicLayoutEffect(() => {
    liveEntriesRef.current = entries
    liveEntryLineMapRef.current = entryLineMap

    const prevSnap = prevEntriesSnapshotRef.current
    const nextLast = entries.length > 0 ? (entries[entries.length - 1] ?? null) : null
    prevEntriesSnapshotRef.current = { length: entries.length, last: nextLast }

    if (entries.length === 0) {
      measuredHeightsRef.current.clear()
      maxRowWidthOwnerRef.current = null
      setMaxRowWidth(0)
      return
    }

    const shrank = entries.length < prevSnap.length
    const prevLast = prevSnap.last
    const prevLastIdx = prevLast ? entryLineMap.get(prevLast.id) : undefined
    const prevLastStillPresent =
      prevLast === null || (prevLastIdx !== undefined && entries[prevLastIdx - 1] === prevLast)
    const datasetReplaced = prevSnap.length > 0 && !prevLastStillPresent

    const owner = maxRowWidthOwnerRef.current
    const ownerIdx = owner ? entryLineMap.get(owner.id) : undefined
    const ownerEvicted =
      owner !== null && (ownerIdx === undefined || entries[ownerIdx - 1] !== owner.entry)

    if (datasetReplaced) {
      measuredHeightsRef.current.clear()
      maxRowWidthOwnerRef.current = null
      setMaxRowWidth(0)
      setMeasureVersion((v) => v + 1)
    } else if (shrank || ownerEvicted) {
      maxRowWidthOwnerRef.current = null
      setMaxRowWidth(0)
    }

    if (measuredHeightsRef.current.size > Math.max(entries.length * 2, 1000)) {
      for (const id of measuredHeightsRef.current.keys()) {
        if (!entryLineMap.has(id)) {
          measuredHeightsRef.current.delete(id)
        }
      }
    }
  }, [entries, entryLineMap])

  // After maxRowWidth resets to 0 (unconstrained natural row widths), synchronously re-measure mounted rows.
  useIsomorphicLayoutEffect(() => {
    if (maxRowWidth !== 0 || wrapLines || !isVirtualized || filteredEntries.length === 0) return
    let widest = 0
    let widestId: string | null = null
    for (const [id, node] of rowElMapRef.current) {
      const sw = node.scrollWidth
      if (sw > widest) {
        widest = sw
        widestId = id
      }
    }
    if (widest > 0 && widestId !== null) {
      const lineNum = entryLineMap.get(widestId)
      const ownerEntry = lineNum !== undefined ? entries[lineNum - 1] : undefined
      maxRowWidthOwnerRef.current = ownerEntry ? { id: widestId, entry: ownerEntry } : null
      setMaxRowWidth(widest)
    }
  }, [entries, entryLineMap, filteredEntries.length, isVirtualized, maxRowWidth, wrapLines])

  // Observe viewport height and width synchronously on mount to avoid initial 320px flash.
  useIsomorphicLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const syncSize = () => {
      const h = vp.clientHeight
      const w = vp.clientWidth
      if (h > 0) setViewportHeight((prev) => (prev === h ? prev : h))
      if (w > 0) setViewportWidth((prev) => (prev === w ? prev : w))
    }
    syncSize()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncSize)
    observer.observe(vp)
    return () => observer.disconnect()
  }, [])

  const applyProgrammaticScrollTop = useCallback((nextTop: number) => {
    const vp = viewportRef.current
    if (!vp) return
    programmaticScrollRef.current = true
    vp.scrollTop = nextTop
    prevScrollTopRef.current = vp.scrollTop
    setScrollTop(vp.scrollTop)
    if (programmaticRafRef.current !== null) {
      cancelAnimationFrame(programmaticRafRef.current)
    }
    if (typeof requestAnimationFrame !== 'undefined') {
      programmaticRafRef.current = requestAnimationFrame(() => {
        programmaticRafRef.current = null
        programmaticScrollRef.current = false
      })
    } else {
      programmaticScrollRef.current = false
    }
  }, [])

  const setLevels = useCallback(
    (next: readonly LogLevel[]) => {
      if (controlledLevels === undefined) setUncontrolledLevels(next)
      onLevelsChange?.(next)
    },
    [controlledLevels, onLevelsChange]
  )

  const setSearch = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) setUncontrolledSearch(next)
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )

  const setCaseSensitive = useCallback(
    (next: boolean) => {
      if (controlledCase === undefined) setUncontrolledCase(next)
      onCaseSensitiveChange?.(next)
    },
    [controlledCase, onCaseSensitiveChange]
  )

  const setWrapLines = useCallback(
    (next: boolean) => {
      if (controlledWrap === undefined) setUncontrolledWrap(next)
      onWrapLinesChange?.(next)
    },
    [controlledWrap, onWrapLinesChange]
  )

  const setTimestampFormat = useCallback(
    (next: LogTimestampFormat) => {
      if (controlledTsFormat === undefined) setUncontrolledTsFormat(next)
      onTimestampFormatChange?.(next)
    },
    [controlledTsFormat, onTimestampFormatChange]
  )

  const setFollow = useCallback(
    (next: boolean) => {
      if (controlledFollow === undefined) setUncontrolledFollow(next)
      onFollowChange?.(next)
      if (next) {
        setUnreadCount(0)
      }
    },
    [controlledFollow, onFollowChange]
  )

  const toggleExpanded = useCallback(
    (entryId: string) => {
      const next = expandedSet.has(entryId)
        ? expandedIds.filter((id) => id !== entryId)
        : [...expandedIds, entryId]
      if (controlledExpanded === undefined) setUncontrolledExpanded(next)
      onExpandedIdsChange?.(next)
    },
    [controlledExpanded, expandedIds, expandedSet, onExpandedIdsChange]
  )

  const toggleLevel = useCallback(
    (level: LogLevel) => {
      if (allLevelsSelected) {
        setLevels([level])
        return
      }
      const next = activeLevelSet.has(level)
        ? activeLevels.filter((item) => item !== level)
        : [...activeLevels, level]
      setLevels(next.length === ALL_LOG_LEVELS.length ? [] : next)
    },
    [activeLevelSet, activeLevels, allLevelsSelected, setLevels]
  )

  const scrollToRowIndex = useCallback(
    (index: number, align: 'center' | 'nearest' = 'center') => {
      const vp = viewportRef.current
      if (!vp || index < 0 || index >= filteredEntries.length) return
      if (isVirtualized) {
        const rowTop = offsets[index] ?? 0
        const rowBottom = offsets[index + 1] ?? rowTop + baseRowHeight
        const maxScroll = Math.max(0, virtualWindow.totalHeight - vp.clientHeight)
        let targetTop = vp.scrollTop
        if (align === 'center') {
          targetTop = rowTop - Math.max(0, (vp.clientHeight - (rowBottom - rowTop)) / 2)
        } else if (rowTop < vp.scrollTop) {
          targetTop = rowTop
        } else if (rowBottom > vp.scrollTop + vp.clientHeight) {
          targetTop = rowBottom - vp.clientHeight
        }
        const clamped = Math.max(0, Math.min(maxScroll, targetTop))
        if (Math.abs(clamped - vp.scrollTop) > 0.5) {
          applyProgrammaticScrollTop(clamped)
        }
      } else {
        const entry = filteredEntries[index]
        if (entry) {
          rowElMapRef.current.get(entry.id)?.scrollIntoView?.({ block: align })
        }
      }
    },
    [
      applyProgrammaticScrollTop,
      baseRowHeight,
      filteredEntries,
      isVirtualized,
      offsets,
      virtualWindow.totalHeight
    ]
  )

  const focusRowByIndex = useCallback(
    (index: number, align: 'center' | 'nearest' = 'nearest') => {
      const target = filteredEntries[index]
      if (!target) return
      setActiveRowId(target.id)
      scrollToRowIndex(index, align)
      const existing = rowElMapRef.current.get(target.id)
      if (existing) {
        existing.focus()
      } else {
        pendingFocusIdRef.current = target.id
      }
    },
    [filteredEntries, scrollToRowIndex]
  )

  useIsomorphicLayoutEffect(() => {
    const pendingId = pendingFocusIdRef.current
    if (!pendingId) return
    const node = rowElMapRef.current.get(pendingId)
    if (node) {
      pendingFocusIdRef.current = null
      node.focus()
    }
  }, [filteredEntries, scrollTop, virtualWindow.startIndex, virtualWindow.endIndex])

  const jumpToBottom = useCallback(
    (enableFollow = true) => {
      const vp = viewportRef.current
      if (vp) {
        const maxScroll = Math.max(
          0,
          (isVirtualized ? Math.max(vp.scrollHeight, virtualWindow.totalHeight) : vp.scrollHeight) -
            vp.clientHeight
        )
        applyProgrammaticScrollTop(maxScroll)
      }
      setUnreadCount(0)
      if (enableFollow) {
        pauseReasonRef.current = 'none'
        hasScrolledUpSincePauseRef.current = false
        if (!isFollowing) {
          setFollow(true)
        }
      }
    },
    [applyProgrammaticScrollTop, isFollowing, isVirtualized, setFollow, virtualWindow.totalHeight]
  )

  // Clamp scrollTop when filtering shrinks content height so viewport never strands in empty space.
  useIsomorphicLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const totalH = isVirtualized ? virtualWindow.totalHeight : vp.scrollHeight
    const maxScroll = Math.max(0, totalH - vp.clientHeight)
    if (vp.scrollTop > maxScroll) {
      applyProgrammaticScrollTop(maxScroll)
    }
  }, [applyProgrammaticScrollTop, filteredEntries.length, isVirtualized, virtualWindow.totalHeight])

  // Auto-follow on mount, ring-buffer tail updates (counting only entries matching active filter), and height growth.
  const tailEntryId = entries.length > 0 ? (entries[entries.length - 1]?.id ?? null) : null
  useIsomorphicLayoutEffect(() => {
    const prevTailId = prevTailIdRef.current
    const prevLen = prevEntriesLenRef.current
    const isMount = isInitialMountRef.current
    isInitialMountRef.current = false
    prevTailIdRef.current = tailEntryId
    prevEntriesLenRef.current = entries.length

    if (entries.length === 0) {
      setUnreadCount(0)
      return
    }

    if (isMount) {
      if (isFollowing) {
        jumpToBottom(false)
      }
      return
    }

    if (tailEntryId !== prevTailId) {
      let addedCount = 0
      if (prevTailId !== null) {
        let foundIndex = -1
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          if (entries[i]?.id === prevTailId) {
            foundIndex = i
            break
          }
        }
        if (foundIndex >= 0) {
          const appended = entries.slice(foundIndex + 1)
          addedCount = filterLogEntries(appended, activeLevels, searchQuery, caseSensitive).length
        } else if (entries.length >= prevLen) {
          addedCount = filteredEntries.length
        } else {
          setUnreadCount(0)
        }
      } else {
        addedCount = filteredEntries.length
      }

      if (isFollowing) {
        jumpToBottom(false)
      } else if (addedCount > 0) {
        setUnreadCount((count) => count + addedCount)
      }
    }
  }, [
    activeLevels,
    caseSensitive,
    entries,
    filteredEntries.length,
    isFollowing,
    jumpToBottom,
    searchQuery,
    tailEntryId
  ])

  // Re-pin to bottom if virtualized tail rows grow on ResizeObserver measurement while following.
  useIsomorphicLayoutEffect(() => {
    if (!isFollowing || filteredEntries.length === 0) return
    const vp = viewportRef.current
    if (!vp) return
    const contentH = isVirtualized
      ? Math.max(vp.scrollHeight, virtualWindow.totalHeight)
      : vp.scrollHeight
    const maxScroll = Math.max(0, contentH - vp.clientHeight)
    if (maxScroll - vp.scrollTop > 1) {
      applyProgrammaticScrollTop(maxScroll)
    }
  }, [
    applyProgrammaticScrollTop,
    filteredEntries.length,
    isFollowing,
    isVirtualized,
    virtualWindow.totalHeight
  ])

  const handleUserScrollIntent = useCallback(() => {
    programmaticScrollRef.current = false
  }, [])

  const handleViewportScroll = useCallback(() => {
    const vp = viewportRef.current
    if (!vp) return
    const top = vp.scrollTop
    const deltaY = top - prevScrollTopRef.current
    const verticalChanged = Math.abs(deltaY) >= 1
    prevScrollTopRef.current = top
    setScrollTop(top)

    if (!verticalChanged || programmaticScrollRef.current) {
      return
    }

    const contentH = isVirtualized
      ? Math.max(vp.scrollHeight, virtualWindow.totalHeight)
      : vp.scrollHeight
    const distanceFromBottom = contentH - vp.clientHeight - top
    const atBottom = distanceFromBottom <= FOLLOW_BOTTOM_THRESHOLD_PX

    if (!atBottom) {
      if (isFollowing) {
        pauseReasonRef.current = 'scroll'
        hasScrolledUpSincePauseRef.current = true
        setFollow(false)
      } else if (deltaY < 0) {
        hasScrolledUpSincePauseRef.current = true
      }
      return
    }

    if (unreadCount > 0 && (deltaY > 0 || hasScrolledUpSincePauseRef.current)) {
      setUnreadCount(0)
    }
    if (!isFollowing && entries.length > 0 && deltaY > 0 && hasScrolledUpSincePauseRef.current) {
      pauseReasonRef.current = 'none'
      hasScrolledUpSincePauseRef.current = false
      setFollow(true)
    }
  }, [
    entries.length,
    isFollowing,
    isVirtualized,
    setFollow,
    unreadCount,
    virtualWindow.totalHeight
  ])

  const stepMatch = useCallback(
    (delta: -1 | 1) => {
      if (!hasSearch || filteredEntries.length === 0) return
      let nextIndex: number
      if (!hasSteppedMatchRef.current && delta === 1 && safeActiveMatchIndex === 0) {
        nextIndex = 0
      } else {
        nextIndex =
          ((((safeActiveMatchIndex < 0 ? 0 : safeActiveMatchIndex) + delta) %
            filteredEntries.length) +
            filteredEntries.length) %
          filteredEntries.length
      }
      hasSteppedMatchRef.current = true
      setActiveMatchIndex(nextIndex)
      if (isFollowing) setFollow(false)
      const matchedEntry = filteredEntries[nextIndex]
      if (matchedEntry) {
        setActiveRowId(matchedEntry.id)
      }
      scrollToRowIndex(nextIndex, 'center')
      announce(labels.matchCount(nextIndex + 1, filteredEntries.length))
    },
    [
      announce,
      filteredEntries,
      hasSearch,
      isFollowing,
      labels,
      safeActiveMatchIndex,
      scrollToRowIndex,
      setFollow
    ]
  )

  const handleCopySingle = useCallback(
    (entry: LogEntry<TData>) => {
      const serialized = serializeLogEntry(entry, timestampFormat, baseTimestampMs)
      onCopyEntry?.(entry, serialized)
      void copyTextToClipboard(serialized).then((ok) => {
        if (!mountedRef.current || !ok) return
        setCopiedId(entry.id)
        announce(labels.copiedLine)
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setCopiedId(null)
        }, 1600)
      })
    },
    [announce, baseTimestampMs, labels.copiedLine, onCopyEntry, timestampFormat]
  )

  const handleCopyAll = useCallback(() => {
    const serialized = serializeLogEntries(filteredEntries, timestampFormat, baseTimestampMs)
    void copyTextToClipboard(serialized).then((ok) => {
      if (!mountedRef.current || !ok) return
      setCopiedAll(true)
      announce(labels.copiedAll)
      if (copyAllTimerRef.current) clearTimeout(copyAllTimerRef.current)
      copyAllTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopiedAll(false)
      }, 1600)
    })
  }, [announce, baseTimestampMs, filteredEntries, labels.copiedAll, timestampFormat])

  const handleDownload = useCallback(() => {
    const serialized = serializeLogEntries(filteredEntries, timestampFormat, baseTimestampMs)
    if (onDownload) {
      onDownload(serialized, filteredEntries)
      return
    }
    triggerTextDownload(serialized, 'kumi-console.log')
  }, [baseTimestampMs, filteredEntries, onDownload, timestampFormat])

  const handleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, entry: LogEntry<TData>, visibleIdx: number) => {
      if (event.target !== event.currentTarget) return

      if (event.key === 'ArrowDown') {
        if (visibleIdx + 1 < filteredEntries.length) {
          event.preventDefault()
          focusRowByIndex(visibleIdx + 1, 'nearest')
        }
        return
      }
      if (event.key === 'ArrowUp') {
        if (visibleIdx - 1 >= 0) {
          event.preventDefault()
          focusRowByIndex(visibleIdx - 1, 'nearest')
        }
        return
      }
      if (event.key === 'Home') {
        if (filteredEntries.length > 0) {
          event.preventDefault()
          focusRowByIndex(0, 'nearest')
        }
        return
      }
      if (event.key === 'End') {
        if (filteredEntries.length > 0) {
          event.preventDefault()
          focusRowByIndex(filteredEntries.length - 1, 'nearest')
        }
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (entry.details !== undefined) {
          toggleExpanded(entry.id)
        }
        onEntryClick?.(entry)
      }
    },
    [filteredEntries.length, focusRowByIndex, onEntryClick, toggleExpanded]
  )

  const bindRowRef = useCallback((entryId: string, node: HTMLDivElement | null) => {
    const prevNode = rowElMapRef.current.get(entryId)
    if (prevNode && prevNode !== node) {
      rowObserverRef.current?.unobserve(prevNode)
      rowElMapRef.current.delete(entryId)
    }
    if (node) {
      rowElMapRef.current.set(entryId, node)
      rowNodeToIdRef.current.set(node, entryId)
      rowObserverRef.current?.observe(node)
    }
  }, [])

  const renderedRange = useMemo(() => {
    if (filteredEntries.length === 0) return []
    const items: Array<{ readonly entry: LogEntry<TData>; readonly index: number }> = []
    const start = isVirtualized ? virtualWindow.startIndex : 0
    const end = isVirtualized ? virtualWindow.endIndex : filteredEntries.length - 1
    for (let i = start; i <= end; i += 1) {
      const entry = filteredEntries[i]
      if (entry) items.push({ entry, index: i })
    }
    return items
  }, [filteredEntries, isVirtualized, virtualWindow.endIndex, virtualWindow.startIndex])

  const nextTimestampFormat = useMemo(() => {
    const idx = TIMESTAMP_FORMATS.indexOf(timestampFormat)
    return TIMESTAMP_FORMATS[(idx + 1) % TIMESTAMP_FORMATS.length] ?? 'time'
  }, [timestampFormat])

  const rootAriaLabel =
    rest['aria-labelledby'] !== undefined
      ? rest['aria-label']
      : (rest['aria-label'] ?? labels.viewerLabel)
  const logAriaLabel = rest['aria-label'] ?? labels.viewerLabel

  const virtualCanvasWidth = !wrapLines && maxRowWidth > viewportWidth ? maxRowWidth : undefined
  const viewportStyle =
    viewportWidth > 0
      ? ({ '--_kumi-log-vp-width': `${viewportWidth}px` } as CSSProperties) // Why: CSS custom property constrains sticky expanded details to viewport width during horizontal scroll.
      : undefined

  return (
    <div
      {...rest}
      ref={mergeRefs(rootRef, ref)}
      dir={effectiveDir}
      role={rest.role ?? 'region'}
      aria-label={rootAriaLabel}
      data-slot="root"
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-wrap={wrapLines ? 'true' : 'false'}
      className={cx(!unstyled && 'kumi-log', classNames?.root, className) || undefined}
    >
      <div role="status" aria-live="polite" aria-atomic="true" style={VISUALLY_HIDDEN_STYLE}>
        {announcement}
      </div>

      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-log-toolbar', classNames?.toolbar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-log-toolbar-start') || undefined}>
            {toolbarStart}
            <div
              role="group"
              aria-label={labels.levelFilterLabel}
              data-slot="level-filter"
              className={cx(!unstyled && 'kumi-log-levels', classNames?.levelFilter) || undefined}
            >
              <button
                type="button"
                aria-pressed={allLevelsSelected}
                data-active={allLevelsSelected ? 'true' : undefined}
                onClick={() => setLevels([])}
                className={cx(!unstyled && 'kumi-log-level-btn') || undefined}
              >
                <span>{labels.allLevels}</span>
                <span className={cx(!unstyled && 'kumi-log-level-count') || undefined}>
                  {entries.length}
                </span>
              </button>
              {ALL_LOG_LEVELS.map((level) => {
                const count = levelCounts[level]
                const active = !allLevelsSelected && activeLevelSet.has(level)
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    data-level={level}
                    data-active={active ? 'true' : undefined}
                    onClick={() => toggleLevel(level)}
                    className={cx(!unstyled && 'kumi-log-level-btn') || undefined}
                  >
                    <span
                      aria-hidden="true"
                      data-level={level}
                      className={cx(!unstyled && 'kumi-log-level-dot') || undefined}
                    />
                    <span>{labels.levelLabels[level]}</span>
                    {count > 0 ? (
                      <span className={cx(!unstyled && 'kumi-log-level-count') || undefined}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-log-toolbar-end') || undefined}>
            <div className={cx(!unstyled && 'kumi-log-search-wrap') || undefined}>
              <Search
                size={13}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-log-search-icon') || undefined}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && searchQuery.length > 0) {
                    event.preventDefault()
                    setSearch('')
                  } else if (event.key === 'Enter' && hasSearch) {
                    event.preventDefault()
                    stepMatch(event.shiftKey ? -1 : 1)
                  }
                }}
                placeholder={labels.searchPlaceholder}
                aria-label={labels.searchPlaceholder}
                data-slot="search-input"
                className={
                  cx(!unstyled && 'kumi-log-search-input', classNames?.searchInput) || undefined
                }
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  aria-label={labels.clearSearch}
                  onClick={() => {
                    setSearch('')
                    searchInputRef.current?.focus()
                  }}
                  className={cx(!unstyled && 'kumi-log-search-clear') || undefined}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {hasSearch ? (
              <div className={cx(!unstyled && 'kumi-log-match-nav') || undefined}>
                <span className={cx(!unstyled && 'kumi-log-match-count') || undefined}>
                  {filteredEntries.length > 0
                    ? labels.matchCount(safeActiveMatchIndex + 1, filteredEntries.length)
                    : labels.noMatches}
                </span>
                <button
                  type="button"
                  disabled={filteredEntries.length === 0}
                  aria-label={labels.previousMatch}
                  onClick={() => stepMatch(-1)}
                  className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
                >
                  <ChevronUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={filteredEntries.length === 0}
                  aria-label={labels.nextMatch}
                  onClick={() => stepMatch(1)}
                  className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
                >
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            <div className={cx(!unstyled && 'kumi-log-actions') || undefined}>
              <button
                type="button"
                aria-label={labels.matchCase}
                aria-pressed={caseSensitive}
                data-active={caseSensitive ? 'true' : undefined}
                title={labels.matchCase}
                onClick={() => setCaseSensitive(!caseSensitive)}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                <CaseSensitive size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={labels.toggleWrap}
                aria-pressed={wrapLines}
                data-active={wrapLines ? 'true' : undefined}
                title={labels.toggleWrap}
                onClick={() => setWrapLines(!wrapLines)}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                <WrapText size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={labels.cycleTimestamp(timestampFormat)}
                title={labels.cycleTimestamp(timestampFormat)}
                onClick={() => setTimestampFormat(nextTimestampFormat)}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                <Clock size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={labels.toggleFollow}
                aria-pressed={isFollowing}
                data-active={isFollowing ? 'true' : undefined}
                title={labels.toggleFollow}
                onClick={() => {
                  if (isFollowing) {
                    pauseReasonRef.current = 'explicit'
                    hasScrolledUpSincePauseRef.current = false
                    setFollow(false)
                  } else {
                    jumpToBottom(true)
                  }
                }}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                <ArrowDownToLine size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={filteredEntries.length === 0}
                aria-label={copiedAll ? labels.copiedAll : labels.copyAll}
                title={copiedAll ? labels.copiedAll : labels.copyAll}
                onClick={handleCopyAll}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                {copiedAll ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                disabled={filteredEntries.length === 0}
                aria-label={labels.downloadLogs}
                title={labels.downloadLogs}
                onClick={handleDownload}
                className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
              >
                <Download size={13} aria-hidden="true" />
              </button>
              {onClear ? (
                <button
                  type="button"
                  disabled={entries.length === 0}
                  aria-label={labels.clearLogs}
                  title={labels.clearLogs}
                  onClick={onClear}
                  className={cx(!unstyled && 'kumi-log-icon-btn') || undefined}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {toolbarEnd}
          </div>
        </div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-log-body') || undefined}>
        <div
          ref={viewportRef}
          role="log"
          aria-live="off"
          aria-label={logAriaLabel}
          data-slot="viewport"
          style={viewportStyle}
          onWheel={handleUserScrollIntent}
          onTouchStart={handleUserScrollIntent}
          onPointerDown={handleUserScrollIntent}
          onScroll={handleViewportScroll}
          className={cx(!unstyled && 'kumi-log-viewport', classNames?.viewport) || undefined}
        >
          {filteredEntries.length === 0 ? (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-log-empty', classNames?.empty) || undefined}
            >
              <span>{isFiltering ? labels.emptyFilteredLogs : labels.emptyLogs}</span>
              {isFiltering ? (
                <button
                  type="button"
                  onClick={() => {
                    setLevels([])
                    setSearch('')
                  }}
                  className={cx(!unstyled && 'kumi-log-reset-btn') || undefined}
                >
                  {labels.clearFilters}
                </button>
              ) : null}
            </div>
          ) : (
            <div
              className={cx(!unstyled && 'kumi-log-canvas') || undefined}
              style={
                isVirtualized
                  ? {
                      position: 'relative',
                      height: virtualWindow.totalHeight + 8,
                      minWidth: '100%',
                      width: virtualCanvasWidth
                    }
                  : undefined
              }
            >
              {renderedRange.map(({ entry, index }) => {
                const hasDetails = entry.details !== undefined
                const isExpanded = hasDetails && expandedSet.has(entry.id)
                const isActiveMatch = hasSearch && index === safeActiveMatchIndex
                const isRovingActive = resolvedActiveRowId === entry.id
                const lineNum = entryLineMap.get(entry.id) ?? index + 1
                const tsText = formatLogTimestamp(entry.timestamp, timestampFormat, baseTimestampMs)
                const durText = formatDurationMs(entry.durationMs)
                const detailsId = `${sanitizedBaseId}-details-${lineNum}`
                const rowStyle: CSSProperties | undefined = isVirtualized
                  ? {
                      position: 'absolute',
                      top: (offsets[index] ?? 0) + 4,
                      insetInlineStart: 0,
                      minWidth: '100%',
                      width: wrapLines ? '100%' : virtualCanvasWidth
                    }
                  : undefined

                return (
                  <div
                    key={entry.id}
                    ref={(node) => bindRowRef(entry.id, node)}
                    style={rowStyle}
                    tabIndex={isRovingActive ? 0 : -1}
                    data-slot="row"
                    data-entry-id={entry.id}
                    data-level={entry.level}
                    data-expanded={isExpanded ? 'true' : undefined}
                    data-active-match={isActiveMatch ? 'true' : undefined}
                    onFocus={() => setActiveRowId(entry.id)}
                    onKeyDown={(event) => handleRowKeyDown(event, entry, index)}
                    onClick={(event) => {
                      if (hasSelectedText()) return
                      if (isInteractiveRowChild(event.target, event.currentTarget)) return
                      setActiveRowId(entry.id)
                      if (hasDetails) toggleExpanded(entry.id)
                      onEntryClick?.(entry)
                    }}
                    className={cx(!unstyled && 'kumi-log-row', classNames?.row) || undefined}
                  >
                    <div className={cx(!unstyled && 'kumi-log-row-main') || undefined}>
                      <span className={cx(!unstyled && 'kumi-log-expand-cell') || undefined}>
                        {hasDetails ? (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-controls={isExpanded ? detailsId : undefined}
                            aria-label={isExpanded ? labels.collapseDetails : labels.expandDetails}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleExpanded(entry.id)
                            }}
                            className={cx(!unstyled && 'kumi-log-expand-btn') || undefined}
                          >
                            {isExpanded ? (
                              <ChevronDown size={12} aria-hidden="true" />
                            ) : (
                              <ChevronRight
                                size={12}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-log-chevron-rtl') || undefined}
                              />
                            )}
                          </button>
                        ) : null}
                      </span>

                      {showLineNumbers ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-log-line-num') || undefined}
                        >
                          {lineNum}
                        </span>
                      ) : null}

                      {timestampFormat !== 'hidden' ? (
                        <span
                          data-ts-format={timestampFormat}
                          className={cx(!unstyled && 'kumi-log-ts') || undefined}
                        >
                          {tsText}
                        </span>
                      ) : null}

                      <span
                        data-level={entry.level}
                        className={cx(!unstyled && 'kumi-log-level-badge') || undefined}
                      >
                        <span aria-hidden="true">{labels.levelShortLabels[entry.level]}</span>
                        <span style={VISUALLY_HIDDEN_STYLE}>{labels.levelLabels[entry.level]}</span>
                      </span>

                      {entry.source ? (
                        <span className={cx(!unstyled && 'kumi-log-source') || undefined}>
                          {renderHighlighted(entry.source, searchQuery, caseSensitive, unstyled)}
                        </span>
                      ) : null}

                      <span className={cx(!unstyled && 'kumi-log-message') || undefined}>
                        {renderHighlighted(entry.message, searchQuery, caseSensitive, unstyled)}
                      </span>

                      {entry.count && entry.count > 1 ? (
                        <span
                          className={cx(!unstyled && 'kumi-log-repeat') || undefined}
                          title={labels.repeatCountLabel(entry.count)}
                        >
                          <span aria-hidden="true">×{entry.count}</span>
                          <span style={VISUALLY_HIDDEN_STYLE}>
                            {labels.repeatCountLabel(entry.count)}
                          </span>
                        </span>
                      ) : null}

                      {durText ? (
                        <span className={cx(!unstyled && 'kumi-log-duration') || undefined}>
                          {durText}
                        </span>
                      ) : null}

                      <button
                        type="button"
                        data-copied={copiedId === entry.id ? 'true' : undefined}
                        aria-label={copiedId === entry.id ? labels.copiedLine : labels.copyLine}
                        title={copiedId === entry.id ? labels.copiedLine : labels.copyLine}
                        onClick={(event) => {
                          event.stopPropagation()
                          handleCopySingle(entry)
                        }}
                        className={cx(!unstyled && 'kumi-log-copy-btn') || undefined}
                      >
                        {copiedId === entry.id ? (
                          <Check size={12} aria-hidden="true" />
                        ) : (
                          <Copy size={12} aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {isExpanded ? (
                      <div
                        id={detailsId}
                        data-slot="details"
                        onClick={(event) => event.stopPropagation()}
                        className={
                          cx(!unstyled && 'kumi-log-details', classNames?.details) || undefined
                        }
                      >
                        {renderEntryDetails ? (
                          renderEntryDetails(entry)
                        ) : (
                          <pre className={cx(!unstyled && 'kumi-log-details-pre') || undefined}>
                            {renderHighlighted(
                              formatDetailsPayload(entry.details),
                              searchQuery,
                              caseSensitive,
                              unstyled
                            )}
                          </pre>
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {!isFollowing && filteredEntries.length > 0 ? (
          <button
            type="button"
            data-slot="follow-banner"
            onClick={() => jumpToBottom(true)}
            className={
              cx(!unstyled && 'kumi-log-follow-banner', classNames?.followBanner) || undefined
            }
          >
            <ArrowDown size={12} aria-hidden="true" />
            <span>{labels.jumpToLatest}</span>
            {unreadCount > 0 ? (
              <span className={cx(!unstyled && 'kumi-log-unread-pill') || undefined}>
                {labels.newEntriesCount(unreadCount)}
              </span>
            ) : null}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function hasSelectedText(): boolean {
  if (typeof window === 'undefined') return false
  return (window.getSelection()?.toString().length ?? 0) > 0
}

function isInteractiveRowChild(target: EventTarget | null, rowEl: HTMLElement): boolean {
  if (!(target instanceof Element)) return false
  const interactive = target.closest(INTERACTIVE_ROW_CHILD_SELECTOR)
  return Boolean(interactive && interactive !== rowEl && rowEl.contains(interactive))
}

function renderHighlighted(
  text: string,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean
): ReactNode {
  const segments = splitHighlightSegments(text, query, caseSensitive)
  if (segments.length === 1 && !segments[0]?.match) {
    return text
  }
  return segments.map((seg, i) =>
    seg.match ? (
      <mark key={i} className={cx(!unstyled && 'kumi-log-mark') || undefined}>
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    )
  )
}

function triggerTextDownload(content: string, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
