// Interactive JsonViewer component with collapsible syntax-colored tree, JSONPath copy, deep search, key sorting, and Tree/Raw toggle (L2 viewers).
import {
  AlertTriangle,
  ArrowDownAZ,
  Braces,
  CaseSensitive,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Copy,
  Link2,
  Search,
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
  buildFlattenedJsonTree,
  collectDefaultExpandedPaths,
  findRawLineMatches,
  parseJsonTextSafe,
  searchJsonValue,
  serializeJsonSafely,
  splitJsonHighlightSegments
} from './jsonUtils.js'
import {
  DEFAULT_JSON_VIEWER_LABELS,
  type JsonTreeNode,
  type JsonViewerLabels,
  type JsonViewerProps,
  type JsonViewMode
} from './types.js'

export function JsonViewer(props: JsonViewerProps): ReactNode {
  const {
    value: valueProp,
    rawText,
    rootName,
    defaultExpandDepth = 2,
    viewMode: controlledViewMode,
    defaultViewMode = 'tree',
    onViewModeChange,
    searchQuery: controlledSearch,
    defaultSearchQuery = '',
    onSearchQueryChange,
    caseSensitive: controlledCase,
    defaultCaseSensitive = false,
    onCaseSensitiveChange,
    sortKeys: controlledSort,
    defaultSortKeys = false,
    onSortKeysChange,
    expandedPaths: controlledExpanded,
    defaultExpandedPaths,
    onExpandedPathsChange,
    activeMatchIndex: controlledMatchIndex,
    defaultActiveMatchIndex = 0,
    onActiveMatchIndexChange,
    onMatchCountChange,
    maxNodes = 8000,
    toolbar = true,
    toolbarStart,
    toolbarEnd,
    onCopyPath,
    onCopyValue,
    onNodeSelect,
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
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (kumi.dir === 'rtl' ? 'rtl' : undefined)
  const sanitizedBaseId = sanitizeDomId('kumi-json', useId())

  const labels = useMemo<JsonViewerLabels>(
    () => ({
      ...DEFAULT_JSON_VIEWER_LABELS,
      ...labelOverrides
    }),
    [labelOverrides]
  )

  const parsed = useMemo(() => {
    if (rawText !== undefined) {
      return parseJsonTextSafe(rawText)
    }
    return { ok: true as const, value: valueProp }
  }, [rawText, valueProp])

  const [uncontrolledViewMode, setUncontrolledViewMode] = useState<JsonViewMode>(defaultViewMode)
  const viewMode = controlledViewMode ?? uncontrolledViewMode

  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const searchQuery = controlledSearch ?? uncontrolledSearch

  const [uncontrolledCase, setUncontrolledCase] = useState(defaultCaseSensitive)
  const caseSensitive = controlledCase ?? uncontrolledCase

  const [uncontrolledSort, setUncontrolledSort] = useState(defaultSortKeys)
  const sortKeys = controlledSort ?? uncontrolledSort

  const initialExpanded = useMemo(() => {
    if (controlledExpanded !== undefined) return controlledExpanded
    if (defaultExpandedPaths !== undefined) return defaultExpandedPaths
    if (!parsed.ok) return []
    return collectDefaultExpandedPaths(parsed.value, defaultExpandDepth, sortKeys)
  }, [controlledExpanded, defaultExpandDepth, defaultExpandedPaths, parsed, sortKeys])

  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState<readonly string[]>(initialExpanded)
  const expandedPaths = controlledExpanded ?? uncontrolledExpanded
  const [searchCollapsedOverrides, setSearchCollapsedOverrides] = useState<ReadonlySet<string>>(
    () => new Set()
  )

  const [selectedPath, setSelectedPath] = useState<string>('$')
  const [uncontrolledMatchIndex, setUncontrolledMatchIndex] = useState(() =>
    Number.isFinite(defaultActiveMatchIndex) ? Math.max(0, Math.floor(defaultActiveMatchIndex)) : 0
  )
  const activeMatchIndex = controlledMatchIndex ?? uncontrolledMatchIndex
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const rootRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const rowElMapRef = useRef(new Map<string, HTMLDivElement>())
  const rawLineElMapRef = useRef(new Map<number, HTMLDivElement>())
  const pendingScrollPathRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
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
    }
  }, [])

  const setActiveMatch = useCallback(
    (next: number) => {
      if (controlledMatchIndex === undefined) setUncontrolledMatchIndex(next)
      onActiveMatchIndexChange?.(next)
    },
    [controlledMatchIndex, onActiveMatchIndexChange]
  )

  // Reset uncontrolled expansion and active match when source payload identity changes cleanly.
  const prevRawRef = useRef(rawText)
  const prevValRef = useRef(valueProp)
  useIsomorphicLayoutEffect(() => {
    if (prevRawRef.current !== rawText || prevValRef.current !== valueProp) {
      prevRawRef.current = rawText
      prevValRef.current = valueProp
      if (controlledExpanded === undefined) {
        setUncontrolledExpanded(initialExpanded)
      }
      setSearchCollapsedOverrides(new Set())
      setSelectedPath('$')
      setActiveMatch(0)
    }
  }, [controlledExpanded, initialExpanded, rawText, setActiveMatch, valueProp])

  const hasSearch = searchQuery.trim().length > 0

  const searchIndex = useMemo(() => {
    if (!parsed.ok || !hasSearch) {
      const matchedPaths: readonly string[] = []
      return {
        matchedPaths,
        matchedPathSet: new Set<string>(),
        revealPathSet: new Set<string>()
      }
    }
    return searchJsonValue(parsed.value, searchQuery, caseSensitive, sortKeys)
  }, [caseSensitive, hasSearch, parsed, searchQuery, sortKeys])

  const searchKey = `${searchQuery}\0${caseSensitive ? '1' : '0'}\0${sortKeys ? '1' : '0'}\0${viewMode}`
  const prevSearchKeyRef = useRef(searchKey)
  useIsomorphicLayoutEffect(() => {
    if (prevSearchKeyRef.current !== searchKey) {
      prevSearchKeyRef.current = searchKey
      setActiveMatch(0)
      setSearchCollapsedOverrides(new Set())
    }
  }, [searchKey, setActiveMatch])

  const effectiveExpandedSet = useMemo(() => {
    const set = new Set(expandedPaths)
    if (hasSearch) {
      for (const path of searchIndex.revealPathSet) {
        if (!searchCollapsedOverrides.has(path)) {
          set.add(path)
        }
      }
    }
    return set
  }, [expandedPaths, hasSearch, searchCollapsedOverrides, searchIndex.revealPathSet])

  const flattened = useMemo(() => {
    if (!parsed.ok) {
      const nodes: readonly JsonTreeNode[] = []
      return { nodes, truncated: false }
    }
    return buildFlattenedJsonTree(parsed.value, effectiveExpandedSet, { sortKeys, maxNodes })
  }, [effectiveExpandedSet, maxNodes, parsed, sortKeys])

  const rawFormatted = useMemo(() => {
    if (!parsed.ok) return rawText ?? ''
    if (viewMode !== 'raw') return ''
    return serializeJsonSafely(parsed.value, sortKeys, 2)
  }, [parsed, rawText, sortKeys, viewMode])

  const rawLines = useMemo(
    () => (viewMode === 'raw' || !parsed.ok ? rawFormatted.split('\n') : []),
    [parsed.ok, rawFormatted, viewMode]
  )
  const rawMatchLineIndices = useMemo(
    () =>
      parsed.ok && hasSearch && viewMode === 'raw'
        ? findRawLineMatches(rawLines, searchQuery, caseSensitive)
        : [],
    [caseSensitive, hasSearch, parsed.ok, rawLines, searchQuery, viewMode]
  )

  const totalMatches =
    viewMode === 'raw' ? rawMatchLineIndices.length : searchIndex.matchedPaths.length

  useEffect(() => {
    onMatchCountChange?.(hasSearch && parsed.ok ? totalMatches : 0)
  }, [hasSearch, onMatchCountChange, parsed.ok, totalMatches])

  const safeMatchIndex =
    hasSearch && totalMatches > 0
      ? ((activeMatchIndex % totalMatches) + totalMatches) % totalMatches
      : -1
  const activeMatchPath =
    viewMode === 'tree' && safeMatchIndex >= 0
      ? (searchIndex.matchedPaths[safeMatchIndex] ?? null)
      : null
  const activeRawMatchLine =
    viewMode === 'raw' && safeMatchIndex >= 0 ? (rawMatchLineIndices[safeMatchIndex] ?? null) : null

  // Scroll active match into view after render (including re-revealed tree paths & raw mode lines).
  useEffect(() => {
    if (!hasSearch || safeMatchIndex < 0) return
    if (viewMode === 'raw' && activeRawMatchLine !== null) {
      rawLineElMapRef.current.get(activeRawMatchLine)?.scrollIntoView?.({ block: 'center' })
      return
    }
    if (viewMode === 'tree') {
      const target = pendingScrollPathRef.current ?? activeMatchPath
      if (target) {
        const el = rowElMapRef.current.get(target)
        if (el) {
          pendingScrollPathRef.current = null
          el.scrollIntoView?.({ block: 'nearest' })
        }
      }
    }
  }, [activeMatchPath, activeRawMatchLine, flattened.nodes, hasSearch, safeMatchIndex, viewMode])

  const resolvedSelectedPath = useMemo(() => {
    if (flattened.nodes.length === 0) return '$'
    if (flattened.nodes.some((node) => node.path === selectedPath)) {
      return selectedPath
    }
    return flattened.nodes[0]?.path ?? '$'
  }, [flattened.nodes, selectedPath])

  const setViewMode = useCallback(
    (next: JsonViewMode) => {
      if (controlledViewMode === undefined) setUncontrolledViewMode(next)
      onViewModeChange?.(next)
    },
    [controlledViewMode, onViewModeChange]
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

  const setSortKeys = useCallback(
    (next: boolean) => {
      if (controlledSort === undefined) setUncontrolledSort(next)
      onSortKeysChange?.(next)
    },
    [controlledSort, onSortKeysChange]
  )

  const updateExpandedPaths = useCallback(
    (next: readonly string[]) => {
      if (controlledExpanded === undefined) setUncontrolledExpanded(next)
      onExpandedPathsChange?.(next)
    },
    [controlledExpanded, onExpandedPathsChange]
  )

  const togglePathExpanded = useCallback(
    (path: string) => {
      const currentlyExpanded = effectiveExpandedSet.has(path)
      if (hasSearch && searchIndex.revealPathSet.has(path)) {
        setSearchCollapsedOverrides((prev) => {
          const next = new Set(prev)
          if (currentlyExpanded) {
            next.add(path)
          } else {
            next.delete(path)
          }
          return next
        })
      }
      const nextPaths = currentlyExpanded
        ? expandedPaths.filter((item) => item !== path)
        : expandedPaths.includes(path)
          ? expandedPaths
          : [...expandedPaths, path]
      updateExpandedPaths(nextPaths)
    },
    [effectiveExpandedSet, expandedPaths, hasSearch, searchIndex.revealPathSet, updateExpandedPaths]
  )

  const handleExpandAll = useCallback(() => {
    if (!parsed.ok) return
    setSearchCollapsedOverrides(new Set())
    updateExpandedPaths(
      collectDefaultExpandedPaths(parsed.value, Number.POSITIVE_INFINITY, sortKeys, maxNodes)
    )
  }, [maxNodes, parsed, sortKeys, updateExpandedPaths])

  const handleCollapseAll = useCallback(() => {
    if (hasSearch) {
      setSearchCollapsedOverrides(new Set(searchIndex.revealPathSet))
    }
    updateExpandedPaths([])
  }, [hasSearch, searchIndex.revealPathSet, updateExpandedPaths])

  const flashCopied = useCallback(
    (key: string, announcementText: string) => {
      if (!mountedRef.current) return
      setCopiedTarget(key)
      announce(announcementText)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopiedTarget(null)
      }, 1500)
    },
    [announce]
  )

  const handleCopyAllJson = useCallback(() => {
    const payload =
      viewMode === 'raw' || !parsed.ok
        ? rawFormatted
        : serializeJsonSafely(parsed.value, sortKeys, 2)
    void copyTextToClipboard(payload).then((ok) => {
      if (ok) flashCopied('__all__', labels.copiedJson)
    })
  }, [flashCopied, labels.copiedJson, parsed, rawFormatted, sortKeys, viewMode])

  const handleCopyNodePath = useCallback(
    (node: JsonTreeNode) => {
      onCopyPath?.(node.path)
      void copyTextToClipboard(node.path).then((ok) => {
        if (ok) flashCopied(`path:${node.path}`, labels.copiedPath)
      })
    },
    [flashCopied, labels.copiedPath, onCopyPath]
  )

  const handleCopyNodeValue = useCallback(
    (node: JsonTreeNode) => {
      const serialized =
        node.kind === 'object' || node.kind === 'array'
          ? serializeJsonSafely(node.value, sortKeys, 2)
          : node.kind === 'string' && typeof node.value === 'string'
            ? node.value
            : node.formattedValue
      onCopyValue?.(node.path, serialized)
      void copyTextToClipboard(serialized).then((ok) => {
        if (ok) flashCopied(`val:${node.path}`, labels.copiedValue)
      })
    },
    [flashCopied, labels.copiedValue, onCopyValue, sortKeys]
  )

  const stepMatch = useCallback(
    (delta: -1 | 1) => {
      if (!hasSearch || totalMatches === 0) return
      const current = safeMatchIndex < 0 ? 0 : safeMatchIndex
      const nextIdx = (((current + delta) % totalMatches) + totalMatches) % totalMatches
      setActiveMatch(nextIdx)

      if (viewMode === 'raw') {
        const lineIdx = rawMatchLineIndices[nextIdx]
        if (lineIdx !== undefined) {
          rawLineElMapRef.current.get(lineIdx)?.scrollIntoView?.({ block: 'center' })
        }
      } else {
        const targetPath = searchIndex.matchedPaths[nextIdx]
        if (targetPath) {
          setSelectedPath(targetPath)
          if (searchCollapsedOverrides.size > 0) {
            setSearchCollapsedOverrides((prev) => {
              let changed = false
              const next = new Set(prev)
              for (const collapsed of prev) {
                if (isSameOrDescendantJsonPath(targetPath, collapsed)) {
                  next.delete(collapsed)
                  changed = true
                }
              }
              return changed ? next : prev
            })
          }
          const el = rowElMapRef.current.get(targetPath)
          if (el) {
            el.scrollIntoView?.({ block: 'center' })
          } else {
            pendingScrollPathRef.current = targetPath
          }
        }
      }
      announce(labels.matchCount(nextIdx + 1, totalMatches))
    },
    [
      announce,
      hasSearch,
      labels,
      rawMatchLineIndices,
      safeMatchIndex,
      searchCollapsedOverrides.size,
      searchIndex.matchedPaths,
      setActiveMatch,
      totalMatches,
      viewMode
    ]
  )

  const focusNodeByPath = useCallback((path: string) => {
    setSelectedPath(path)
    const el = rowElMapRef.current.get(path)
    if (el) {
      el.focus()
      el.scrollIntoView?.({ block: 'nearest' })
    }
  }, [])

  const handleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, node: JsonTreeNode, index: number) => {
      if (event.target !== event.currentTarget) return

      const rowIsRtl = explicitDir
        ? explicitDir === 'rtl'
        : kumi.dir === 'rtl' ||
          (typeof getComputedStyle === 'function' &&
            getComputedStyle(event.currentTarget).direction === 'rtl')
      const expandKey = rowIsRtl ? 'ArrowLeft' : 'ArrowRight'
      const collapseKey = rowIsRtl ? 'ArrowRight' : 'ArrowLeft'

      if (event.key === 'ArrowDown') {
        const next = flattened.nodes[index + 1]
        if (next) {
          event.preventDefault()
          focusNodeByPath(next.path)
        }
        return
      }
      if (event.key === 'ArrowUp') {
        const prev = flattened.nodes[index - 1]
        if (prev) {
          event.preventDefault()
          focusNodeByPath(prev.path)
        }
        return
      }
      if (event.key === 'Home') {
        const first = flattened.nodes[0]
        if (first) {
          event.preventDefault()
          focusNodeByPath(first.path)
        }
        return
      }
      if (event.key === 'End') {
        const last = flattened.nodes[flattened.nodes.length - 1]
        if (last) {
          event.preventDefault()
          focusNodeByPath(last.path)
        }
        return
      }
      if (event.key === expandKey) {
        if (node.expandable) {
          event.preventDefault()
          if (!effectiveExpandedSet.has(node.path)) {
            togglePathExpanded(node.path)
          } else {
            const firstChild = flattened.nodes[index + 1]
            if (firstChild && firstChild.parentPath === node.path) {
              focusNodeByPath(firstChild.path)
            }
          }
        }
        return
      }
      if (event.key === collapseKey) {
        event.preventDefault()
        if (node.expandable && effectiveExpandedSet.has(node.path)) {
          togglePathExpanded(node.path)
        } else if (node.parentPath !== null) {
          focusNodeByPath(node.parentPath)
        }
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (node.expandable) {
          togglePathExpanded(node.path)
        }
        onNodeSelect?.(node)
      }
    },
    [
      effectiveExpandedSet,
      explicitDir,
      flattened.nodes,
      focusNodeByPath,
      kumi.dir,
      onNodeSelect,
      togglePathExpanded
    ]
  )

  const handleRootKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (
        toolbar &&
        parsed.ok &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'f'
      ) {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
      rest.onKeyDown?.(event)
    },
    [parsed.ok, rest, toolbar]
  )

  const rootAriaLabel =
    rest['aria-labelledby'] !== undefined
      ? rest['aria-label']
      : (rest['aria-label'] ?? labels.viewerLabel)

  return (
    <div
      {...rest}
      ref={mergeRefs(rootRef, ref)}
      dir={stampedDir}
      role={rest.role ?? 'region'}
      aria-label={rootAriaLabel}
      onKeyDown={handleRootKeyDown}
      data-slot="root"
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      className={cx(!unstyled && 'kumi-json', classNames?.root, className) || undefined}
    >
      <div role="status" aria-live="polite" aria-atomic="true" style={VISUALLY_HIDDEN_STYLE}>
        {announcement}
      </div>

      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-json-toolbar', classNames?.toolbar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-json-toolbar-start') || undefined}>
            {toolbarStart}
            <div
              role="group"
              aria-label={labels.viewModeGroupLabel}
              className={cx(!unstyled && 'kumi-json-mode-group') || undefined}
            >
              <button
                type="button"
                disabled={!parsed.ok}
                aria-pressed={parsed.ok && viewMode === 'tree'}
                data-active={parsed.ok && viewMode === 'tree' ? 'true' : undefined}
                onClick={() => setViewMode('tree')}
                className={cx(!unstyled && 'kumi-json-mode-btn') || undefined}
              >
                <Braces size={12} aria-hidden="true" />
                <span>{labels.treeView}</span>
              </button>
              <button
                type="button"
                disabled={!parsed.ok}
                aria-pressed={parsed.ok && viewMode === 'raw'}
                data-active={parsed.ok && viewMode === 'raw' ? 'true' : undefined}
                onClick={() => setViewMode('raw')}
                className={cx(!unstyled && 'kumi-json-mode-btn') || undefined}
              >
                <Code2 size={12} aria-hidden="true" />
                <span>{labels.rawView}</span>
              </button>
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-json-toolbar-end') || undefined}>
            {parsed.ok ? (
              <>
                <div className={cx(!unstyled && 'kumi-json-search-wrap') || undefined}>
                  <Search
                    size={13}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-json-search-icon') || undefined}
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return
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
                      cx(!unstyled && 'kumi-json-search-input', classNames?.searchInput) ||
                      undefined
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
                      className={cx(!unstyled && 'kumi-json-search-clear') || undefined}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {hasSearch ? (
                  <div className={cx(!unstyled && 'kumi-json-match-nav') || undefined}>
                    <span className={cx(!unstyled && 'kumi-json-match-count') || undefined}>
                      {totalMatches > 0
                        ? labels.matchCount(safeMatchIndex + 1, totalMatches)
                        : labels.noMatches}
                    </span>
                    <button
                      type="button"
                      disabled={totalMatches === 0}
                      aria-label={labels.previousMatch}
                      onClick={() => stepMatch(-1)}
                      className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                    >
                      <ChevronUp size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={totalMatches === 0}
                      aria-label={labels.nextMatch}
                      onClick={() => stepMatch(1)}
                      className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                    >
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                <div className={cx(!unstyled && 'kumi-json-actions') || undefined}>
                  <button
                    type="button"
                    aria-label={labels.matchCase}
                    aria-pressed={caseSensitive}
                    data-active={caseSensitive ? 'true' : undefined}
                    title={labels.matchCase}
                    onClick={() => setCaseSensitive(!caseSensitive)}
                    className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                  >
                    <CaseSensitive size={14} aria-hidden="true" />
                  </button>
                  {viewMode === 'tree' ? (
                    <>
                      <button
                        type="button"
                        aria-label={labels.expandAll}
                        title={labels.expandAll}
                        onClick={handleExpandAll}
                        className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                      >
                        <ChevronsUpDown size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={labels.collapseAll}
                        title={labels.collapseAll}
                        onClick={handleCollapseAll}
                        className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                      >
                        <ChevronsDownUp size={13} aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    aria-label={labels.sortKeys}
                    aria-pressed={sortKeys}
                    data-active={sortKeys ? 'true' : undefined}
                    title={labels.sortKeys}
                    onClick={() => setSortKeys(!sortKeys)}
                    className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                  >
                    <ArrowDownAZ size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={copiedTarget === '__all__' ? labels.copiedJson : labels.copyJson}
                    title={copiedTarget === '__all__' ? labels.copiedJson : labels.copyJson}
                    data-copied={copiedTarget === '__all__' ? 'true' : undefined}
                    onClick={handleCopyAllJson}
                    className={cx(!unstyled && 'kumi-json-icon-btn') || undefined}
                  >
                    {copiedTarget === '__all__' ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </>
            ) : null}
            {toolbarEnd}
          </div>
        </div>
      ) : null}

      {!parsed.ok ? (
        <div
          role="alert"
          data-slot="error"
          className={cx(!unstyled && 'kumi-json-error', classNames?.error) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-json-error-head') || undefined}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{labels.invalidJsonTitle}</span>
          </div>
          <p className={cx(!unstyled && 'kumi-json-error-msg') || undefined}>{parsed.error}</p>
          {rawText ? (
            <pre className={cx(!unstyled && 'kumi-json-raw-pre') || undefined}>{rawText}</pre>
          ) : null}
        </div>
      ) : viewMode === 'raw' ? (
        <div
          data-slot="raw"
          className={cx(!unstyled && 'kumi-json-raw', classNames?.raw) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-json-raw-lines') || undefined}>
            {rawLines.map((line, idx) => {
              const isLineActive = activeRawMatchLine === idx
              return (
                <div
                  key={idx}
                  ref={(el) => {
                    if (el) {
                      rawLineElMapRef.current.set(idx, el)
                    } else {
                      rawLineElMapRef.current.delete(idx)
                    }
                  }}
                  data-active-match={isLineActive ? 'true' : undefined}
                  className={cx(!unstyled && 'kumi-json-raw-line') || undefined}
                >
                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-json-raw-num') || undefined}
                  >
                    {idx + 1}
                  </span>
                  <span className={cx(!unstyled && 'kumi-json-raw-code') || undefined}>
                    {renderHighlighted(line, searchQuery, caseSensitive, unstyled, isLineActive)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <>
          <div className={cx(!unstyled && 'kumi-json-scroll') || undefined}>
            <div
              role="tree"
              aria-labelledby={rest['aria-labelledby']}
              aria-label={
                rest['aria-labelledby'] !== undefined
                  ? rest['aria-label']
                  : (rest['aria-label'] ?? labels.viewerLabel)
              }
              data-slot="tree"
              className={cx(!unstyled && 'kumi-json-tree', classNames?.tree) || undefined}
            >
              {flattened.nodes.map((node, index) => {
                const isExpanded = node.expandable && effectiveExpandedSet.has(node.path)
                const isSelected = resolvedSelectedPath === node.path
                const isMatched = searchIndex.matchedPathSet.has(node.path)
                const isActiveMatch = activeMatchPath === node.path
                const contentId = `${sanitizedBaseId}-row-${index}`
                const countLabel =
                  node.kind === 'array'
                    ? labels.itemCount(node.childCount)
                    : labels.keyCount(node.childCount)
                const pathCopied = copiedTarget === `path:${node.path}`
                const valCopied = copiedTarget === `val:${node.path}`

                const nodeDisplayLabel = node.keyName ?? rootName ?? node.path

                return (
                  <div
                    key={node.path}
                    role="group"
                    data-slot="row"
                    data-selected={isSelected ? 'true' : undefined}
                    data-matched={isMatched ? 'true' : undefined}
                    data-active-match={isActiveMatch ? 'true' : undefined}
                    style={
                      { '--_kumi-json-depth': node.depth } as CSSProperties // Why: CSS custom property drives RTL-safe inline indentation per tree level.
                    }
                    className={cx(!unstyled && 'kumi-json-row', classNames?.row) || undefined}
                  >
                    <div
                      ref={(el) => {
                        if (el) {
                          rowElMapRef.current.set(node.path, el)
                        } else {
                          rowElMapRef.current.delete(node.path)
                        }
                      }}
                      role="treeitem"
                      aria-labelledby={contentId}
                      aria-level={node.depth + 1}
                      aria-posinset={node.posInSet}
                      aria-setsize={node.setSize}
                      aria-expanded={node.expandable ? isExpanded : undefined}
                      aria-selected={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      data-path={node.path}
                      data-kind={node.kind}
                      data-selected={isSelected ? 'true' : undefined}
                      data-matched={isMatched ? 'true' : undefined}
                      data-active-match={isActiveMatch ? 'true' : undefined}
                      onFocus={() => setSelectedPath(node.path)}
                      onClick={(event) => {
                        if (hasSelectedTextIn(event.currentTarget)) return
                        setSelectedPath(node.path)
                        if (node.expandable) {
                          togglePathExpanded(node.path)
                        }
                        onNodeSelect?.(node)
                      }}
                      onKeyDown={(event) => handleRowKeyDown(event, node, index)}
                      className={cx(!unstyled && 'kumi-json-treeitem') || undefined}
                    >
                      <span
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-json-chevron-slot') || undefined}
                      >
                        {node.expandable ? (
                          <span
                            title={
                              isExpanded
                                ? labels.collapseNode(nodeDisplayLabel)
                                : labels.expandNode(nodeDisplayLabel)
                            }
                            onClick={(event) => {
                              event.stopPropagation()
                              setSelectedPath(node.path)
                              togglePathExpanded(node.path)
                              rowElMapRef.current.get(node.path)?.focus()
                            }}
                            className={cx(!unstyled && 'kumi-json-chevron-hit') || undefined}
                          >
                            {isExpanded ? (
                              <ChevronDown size={12} aria-hidden="true" />
                            ) : (
                              <ChevronRight
                                size={12}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-json-chevron-rtl') || undefined}
                              />
                            )}
                          </span>
                        ) : null}
                      </span>

                      <span
                        id={contentId}
                        className={cx(!unstyled && 'kumi-json-row-content') || undefined}
                      >
                        {node.keyName !== null ? (
                          <>
                            <span
                              className={
                                cx(
                                  !unstyled &&
                                    (node.isArrayIndex ? 'kumi-json-index' : 'kumi-json-key')
                                ) || undefined
                              }
                            >
                              {renderHighlighted(
                                node.keyName,
                                searchQuery,
                                caseSensitive,
                                unstyled,
                                isActiveMatch
                              )}
                            </span>
                            <span
                              aria-hidden="true"
                              className={cx(!unstyled && 'kumi-json-colon') || undefined}
                            >
                              :
                            </span>
                          </>
                        ) : rootName ? (
                          <>
                            <span className={cx(!unstyled && 'kumi-json-root-name') || undefined}>
                              {rootName}
                            </span>
                            <span
                              aria-hidden="true"
                              className={cx(!unstyled && 'kumi-json-colon') || undefined}
                            >
                              :
                            </span>
                          </>
                        ) : null}

                        {node.kind === 'object' || node.kind === 'array' ? (
                          <>
                            <span className={cx(!unstyled && 'kumi-json-brace') || undefined}>
                              {node.expandable
                                ? isExpanded
                                  ? node.kind === 'array'
                                    ? '['
                                    : '{'
                                  : node.previewText
                                : node.kind === 'array'
                                  ? '[]'
                                  : '{}'}
                            </span>
                            <span className={cx(!unstyled && 'kumi-json-count') || undefined}>
                              {countLabel}
                            </span>
                          </>
                        ) : (
                          <span
                            data-kind={node.kind}
                            className={cx(!unstyled && 'kumi-json-val') || undefined}
                          >
                            {renderHighlighted(
                              node.formattedValue,
                              searchQuery,
                              caseSensitive,
                              unstyled,
                              isActiveMatch
                            )}
                          </span>
                        )}
                      </span>
                    </div>

                    <span
                      className={cx(!unstyled && 'kumi-json-row-actions') || undefined}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        tabIndex={isSelected ? 0 : -1}
                        data-copied={pathCopied ? 'true' : undefined}
                        aria-label={pathCopied ? labels.copiedPath : labels.copyPath}
                        title={`${labels.copyPath}: ${node.path}`}
                        onClick={() => handleCopyNodePath(node)}
                        className={cx(!unstyled && 'kumi-json-row-btn') || undefined}
                      >
                        {pathCopied ? (
                          <Check size={11} aria-hidden="true" />
                        ) : (
                          <Link2 size={11} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        tabIndex={isSelected ? 0 : -1}
                        data-copied={valCopied ? 'true' : undefined}
                        aria-label={valCopied ? labels.copiedValue : labels.copyValue}
                        title={labels.copyValue}
                        onClick={() => handleCopyNodeValue(node)}
                        className={cx(!unstyled && 'kumi-json-row-btn') || undefined}
                      >
                        {valCopied ? (
                          <Check size={11} aria-hidden="true" />
                        ) : (
                          <Copy size={11} aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
          {flattened.truncated ? (
            <div className={cx(!unstyled && 'kumi-json-truncated') || undefined}>
              {labels.truncatedNotice(maxNodes)}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function hasSelectedTextIn(container: HTMLElement): boolean {
  if (typeof window === 'undefined') return false
  const sel = window.getSelection()
  if (!sel || sel.toString().length === 0) return false
  return Boolean(sel.anchorNode && container.contains(sel.anchorNode))
}

function renderHighlighted(
  text: string,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean,
  isActiveMatch: boolean
): ReactNode {
  const segments = splitJsonHighlightSegments(text, query, caseSensitive)
  if (segments.length === 1 && !segments[0]?.match) {
    return text
  }
  return segments.map((seg, i) =>
    seg.match ? (
      <mark
        key={i}
        data-active-match={isActiveMatch ? 'true' : undefined}
        className={cx(!unstyled && 'kumi-json-mark') || undefined}
      >
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    )
  )
}

function isSameOrDescendantJsonPath(targetPath: string, ancestorPath: string): boolean {
  if (targetPath === ancestorPath) return true
  if (!targetPath.startsWith(ancestorPath)) return false
  const nextChar = targetPath[ancestorPath.length]
  return nextChar === '.' || nextChar === '['
}
