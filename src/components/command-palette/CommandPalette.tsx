// Multi-page fuzzy CommandPalette supporting modal and inline modes (zero optional peers).
import { ArrowLeft, ChevronRight, CornerDownLeft, Loader2, Search, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  DirectionAdapter,
  ModalOverlayAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { rankCommandItems, splitTextByRanges, type RankedCommandEntry } from './fuzzy.js'
import {
  DEFAULT_COMMAND_PALETTE_LABELS,
  type CommandItem,
  type CommandPaletteLabels,
  type CommandPaletteProps,
  type CommandPaletteScope
} from './types.js'

const EMPTY_STRINGS: readonly string[] = []

interface ResolvedPage {
  readonly id: string
  readonly title: string
  readonly placeholder?: string
  readonly items: readonly CommandItem[]
}

export function CommandPalette(props: CommandPaletteProps): ReactNode {
  const {
    items,
    mode = 'modal',
    placement = 'top',
    inputPosition = 'top',
    density: propDensity,
    open: controlledOpen,
    defaultOpen = false,
    onOpenChange,
    query: controlledQuery,
    defaultQuery = '',
    onQueryChange,
    scopes,
    activeScope: controlledScope,
    defaultActiveScope,
    onActiveScopeChange,
    recentIds = EMPTY_STRINGS,
    maxRecent = 4,
    loading = false,
    filter = true,
    closeOnSelect = true,
    onSelectItem,
    onSelectError,
    renderPreview,
    footer = true,
    footerEnd,
    emptyState,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    ...rest
  } = props

  const instanceId = useId()
  const listboxId = `${instanceId}-listbox`
  const { dir: providerDir, density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (providerDir === 'rtl' ? 'rtl' : undefined)

  const labels = useMemo<CommandPaletteLabels>(
    () => ({ ...DEFAULT_COMMAND_PALETTE_LABELS, ...customLabels }),
    [customLabels]
  )

  // Controlled / uncontrolled open state (used in modal mode)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const isOpen = mode === 'inline' ? true : (controlledOpen ?? uncontrolledOpen)
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange]
  )

  // Controlled / uncontrolled query
  const [uncontrolledQuery, setUncontrolledQuery] = useState(defaultQuery)
  const query = controlledQuery ?? uncontrolledQuery
  const setQuery = useCallback(
    (next: string) => {
      if (controlledQuery === undefined) setUncontrolledQuery(next)
      onQueryChange?.(next)
    },
    [controlledQuery, onQueryChange]
  )

  // Controlled / uncontrolled bottom scope filter menu state
  const hasScopes = Boolean(scopes && scopes.length > 0)
  const initialScopeId =
    defaultActiveScope ?? scopes?.find((s) => !s.disabled)?.id ?? scopes?.[0]?.id
  const [uncontrolledScope, setUncontrolledScope] = useState<string | undefined>(initialScopeId)
  const resolvedActiveScope = useMemo(() => {
    if (!scopes || scopes.length === 0) return undefined
    const candidate = controlledScope ?? uncontrolledScope
    if (candidate !== undefined && scopes.some((s) => s.id === candidate)) {
      return candidate
    }
    return scopes.find((s) => !s.disabled)?.id ?? scopes[0]?.id
  }, [scopes, controlledScope, uncontrolledScope])

  const scopeTabRefs = useRef<(HTMLButtonElement | null)[]>([])

  // Multi-level nested command page stack (resolved dynamically from live props.items)
  const [pageIds, setPageIds] = useState<readonly string[]>(EMPTY_STRINGS)
  const { trail, activeItems, activePage } = useMemo(
    () => resolvePageTrail(items, pageIds),
    [items, pageIds]
  )
  const pageDepthRef = useRef(trail.length)
  useIsomorphicLayoutEffect(() => {
    pageDepthRef.current = trail.length
  }, [trail.length])

  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const optionElementsRef = useRef<Map<number, HTMLDivElement>>(new Map())
  const optionRefCallbacksRef = useRef<Map<number, (el: HTMLDivElement | null) => void>>(new Map())
  const lastPointerPosRef = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const scrollOnActiveChangeRef = useRef(false)
  const isComposingRef = useRef(false)

  const selectScope = useCallback(
    (scopeId: string, refocusInput = false) => {
      if (!scopes) return
      const target = scopes.find((s) => s.id === scopeId)
      if (!target || target.disabled) return
      if (controlledScope === undefined) setUncontrolledScope(scopeId)
      onActiveScopeChange?.(scopeId)
      setActiveItemId(null)
      if (listRef.current) listRef.current.scrollTop = 0
      if (refocusInput) {
        inputRef.current?.focus({ preventScroll: true })
      }
    },
    [scopes, controlledScope, onActiveScopeChange]
  )

  const cycleScope = useCallback(
    (step: 1 | -1) => {
      if (!scopes || scopes.length < 2) return
      const enabled = scopes.filter((s) => !s.disabled)
      if (enabled.length < 2) return
      const curIdx = enabled.findIndex((s) => s.id === resolvedActiveScope)
      const nextIdx = ((curIdx < 0 ? 0 : curIdx) + step + enabled.length) % enabled.length
      const nextScope = enabled[nextIdx]
      if (nextScope) {
        selectScope(nextScope.id, true)
      }
    },
    [scopes, resolvedActiveScope, selectScope]
  )

  const getOptionRef = useCallback((index: number) => {
    let cb = optionRefCallbacksRef.current.get(index)
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        if (el) optionElementsRef.current.set(index, el)
        else optionElementsRef.current.delete(index)
      }
      optionRefCallbacksRef.current.set(index, cb)
    }
    return cb
  }, [])

  // Reset transient modal state on close (zero 1-frame stale flash on reopen; preserves initial defaultQuery).
  const prevOpenRef = useRef(isOpen)
  useIsomorphicLayoutEffect(() => {
    if (mode === 'modal' && prevOpenRef.current && !isOpen) {
      setPageIds(EMPTY_STRINGS)
      setActiveItemId(null)
      lastPointerPosRef.current = null
      isComposingRef.current = false
      if (controlledQuery === undefined) setUncontrolledQuery(defaultQuery)
      if (controlledScope === undefined) setUncontrolledScope(initialScopeId)
    } else if (mode === 'modal' && !prevOpenRef.current && isOpen) {
      lastPointerPosRef.current = null
      isComposingRef.current = false
    }
    prevOpenRef.current = isOpen
  }, [mode, isOpen, controlledQuery, defaultQuery, controlledScope, initialScopeId])

  // Clear composing flag cleanly on unmount.
  useEffect(
    () => () => {
      isComposingRef.current = false
    },
    []
  )

  const allDeclaredScopes = useMemo(() => collectDeclaredScopes(items), [items])
  const activeItemsHaveScopes = useMemo(
    () => activeItems.some((item) => item.scope !== undefined),
    [activeItems]
  )
  // On subpages with client-side filtering, only show/apply scopes when the subpage actually has scoped items.
  const showScopeBar = Boolean(
    hasScopes && scopes && (trail.length === 0 || !filter || activeItemsHaveScopes)
  )

  // Filter active page items by active scope when client-side filtering is enabled and items declare scopes.
  const scopedItems = useMemo(() => {
    if (!filter || !showScopeBar || !scopes || !resolvedActiveScope || !activeItemsHaveScopes) {
      return activeItems
    }
    if (isUnfilteredScope(resolvedActiveScope, scopes, allDeclaredScopes)) {
      return activeItems
    }
    return activeItems.filter((item) => item.scope === resolvedActiveScope)
  }, [
    filter,
    showScopeBar,
    scopes,
    resolvedActiveScope,
    activeItemsHaveScopes,
    allDeclaredScopes,
    activeItems
  ])

  // Rank & group visible commands
  const rankedGroups = useMemo(
    () =>
      rankCommandItems(scopedItems, query, {
        filter,
        recentIds,
        maxRecent,
        recentGroupLabel: labels.recentGroup,
        isRootPage: trail.length === 0
      }),
    [scopedItems, query, filter, recentIds, maxRecent, labels.recentGroup, trail.length]
  )

  const flatEntries = useMemo<readonly RankedCommandEntry[]>(() => {
    const list: RankedCommandEntry[] = []
    for (const group of rankedGroups) {
      for (const entry of group.entries) list.push(entry)
    }
    return list
  }, [rankedGroups])

  // Prune cached option ref callbacks if result count shrinks significantly
  useEffect(() => {
    if (optionRefCallbacksRef.current.size > Math.max(64, flatEntries.length * 2)) {
      for (const idx of optionRefCallbacksRef.current.keys()) {
        if (idx >= flatEntries.length) {
          optionRefCallbacksRef.current.delete(idx)
        }
      }
    }
  }, [flatEntries.length])

  const activeIndex = useMemo(() => {
    if (flatEntries.length === 0) return -1
    if (activeItemId) {
      const idx = flatEntries.findIndex(
        (entry) => entry.item.id === activeItemId && !entry.item.disabled
      )
      if (idx >= 0) return idx
    }
    return findFirstEnabledIndex(flatEntries)
  }, [flatEntries, activeItemId])

  const activeEntry = activeIndex >= 0 ? (flatEntries[activeIndex] ?? null) : null
  const pageKey = trail.map((p) => p.id).join('/')
  const activeOptionId =
    activeEntry !== null
      ? buildOptionDomId(instanceId, pageKey, activeEntry.item.id, activeIndex)
      : undefined

  // Reset list scroll position to top whenever switching pages, scopes, or changing query so top group heading stays visible.
  useIsomorphicLayoutEffect(() => {
    const listEl = listRef.current
    if (listEl) listEl.scrollTop = 0
  }, [pageKey, query, resolvedActiveScope])

  // Scroll keyboard-highlighted option into view smoothly (never triggered by pointer hover; index 0 pins top heading).
  useIsomorphicLayoutEffect(() => {
    if (!scrollOnActiveChangeRef.current) return
    scrollOnActiveChangeRef.current = false
    if (activeIndex < 0) return
    if (activeIndex === 0 && listRef.current) {
      listRef.current.scrollTop = 0
      return
    }
    const el = optionElementsRef.current.get(activeIndex)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIndex])

  const popPage = useCallback(() => {
    setPageIds(trail.slice(0, -1).map((p) => p.id))
    setQuery('')
    setActiveItemId(null)
    lastPointerPosRef.current = null
    inputRef.current?.focus()
  }, [trail, setQuery])

  const jumpToPageDepth = useCallback(
    (depth: number) => {
      setPageIds(trail.slice(0, Math.max(0, depth)).map((p) => p.id))
      setQuery('')
      setActiveItemId(null)
      lastPointerPosRef.current = null
      inputRef.current?.focus()
    },
    [trail, setQuery]
  )

  const executeItem = useCallback(
    (item: CommandItem) => {
      if (item.disabled) return
      if (item.children && item.children.length > 0) {
        setPageIds([...trail.map((p) => p.id), item.id])
        setQuery('')
        setActiveItemId(null)
        lastPointerPosRef.current = null
        inputRef.current?.focus()
        return
      }

      const shouldClose = mode === 'modal' && closeOnSelect && !item.keepOpen
      try {
        onSelectItem?.(item)
        const result = item.onSelect?.()
        if (result && typeof result.then === 'function' && onSelectError) {
          void result.then(undefined, (error: unknown) => {
            onSelectError(error, item)
          })
        }
      } finally {
        if (shouldClose) {
          setOpen(false)
        }
      }
    },
    [trail, onSelectItem, onSelectError, mode, closeOnSelect, setOpen, setQuery]
  )

  const selectActiveByKeyboard = (index: number): void => {
    if (index < 0) return
    const entry = flatEntries[index]
    if (!entry) return
    scrollOnActiveChangeRef.current = true
    setActiveItemId(entry.item.id)
  }

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      selectActiveByKeyboard(findNextEnabledIndex(flatEntries, activeIndex, 1))
      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      selectActiveByKeyboard(
        findNextEnabledIndex(flatEntries, activeIndex < 0 ? 0 : activeIndex, -1)
      )
      return
    }

    if (event.key === 'PageDown') {
      event.preventDefault()
      if (flatEntries.length === 0) return
      const target = Math.min(flatEntries.length - 1, Math.max(0, activeIndex) + 6)
      const resolved = findClampedEnabledIndex(flatEntries, target, 'down')
      selectActiveByKeyboard(resolved)
      return
    }

    if (event.key === 'PageUp') {
      event.preventDefault()
      if (flatEntries.length === 0) return
      const target = Math.max(0, Math.max(0, activeIndex) - 6)
      const resolved = findClampedEnabledIndex(flatEntries, target, 'up')
      selectActiveByKeyboard(resolved)
      return
    }

    if (event.key === 'Home' && (event.altKey || event.ctrlKey || query.length === 0)) {
      event.preventDefault()
      selectActiveByKeyboard(findFirstEnabledIndex(flatEntries))
      return
    }

    if (event.key === 'End' && (event.altKey || event.ctrlKey || query.length === 0)) {
      event.preventDefault()
      selectActiveByKeyboard(findLastEnabledIndex(flatEntries))
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (activeEntry) {
        executeItem(activeEntry.item)
      }
      return
    }

    if (event.key === 'Backspace' && query.length === 0 && trail.length > 0) {
      event.preventDefault()
      popPage()
    }
  }

  const handleOptionPointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
    entry: RankedCommandEntry
  ): void => {
    if (entry.item.disabled) return
    const prev = lastPointerPosRef.current
    if (prev && Math.abs(prev.x - event.clientX) <= 1 && Math.abs(prev.y - event.clientY) <= 1) {
      return
    }
    lastPointerPosRef.current = { x: event.clientX, y: event.clientY }
    if (activeItemId !== entry.item.id) {
      scrollOnActiveChangeRef.current = false
      setActiveItemId(entry.item.id)
    }
  }

  const previewNode = useMemo(() => {
    if (renderPreview) return renderPreview(activeEntry?.item ?? null)
    return activeEntry?.item.preview ?? null
  }, [renderPreview, activeEntry])

  const hasActivePagePreview = useMemo(
    () => activeItems.some((it) => it.preview !== undefined),
    [activeItems]
  )
  const hasPreviewPane = Boolean(renderPreview) || (flatEntries.length > 0 && hasActivePagePreview)
  const placeholderText = activePage?.placeholder ?? labels.searchPlaceholder
  const hasResults = flatEntries.length > 0
  const showEscFooterHint =
    trail.length > 0 || mode === 'modal' || (mode === 'inline' && query.length > 0)

  const handleScopeBarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!scopes || scopes.length === 0) return
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return
    }
    const isRtl =
      stampedDir === 'rtl' ||
      (typeof getComputedStyle === 'function' &&
        getComputedStyle(event.currentTarget).direction === 'rtl')

    const enabledIndices: number[] = []
    scopes.forEach((s, idx) => {
      if (!s.disabled) enabledIndices.push(idx)
    })
    if (enabledIndices.length === 0) return

    const currentScopeIdx = scopes.findIndex((s) => s.id === resolvedActiveScope)
    const currentPos = Math.max(0, enabledIndices.indexOf(currentScopeIdx))

    let nextPos: number | null = null
    if (event.key === 'Home') {
      nextPos = 0
    } else if (event.key === 'End') {
      nextPos = enabledIndices.length - 1
    } else if (event.key === 'ArrowRight') {
      nextPos = (currentPos + (isRtl ? -1 : 1) + enabledIndices.length) % enabledIndices.length
    } else if (event.key === 'ArrowLeft') {
      nextPos = (currentPos + (isRtl ? 1 : -1) + enabledIndices.length) % enabledIndices.length
    }
    if (nextPos === null) return

    const targetIndex = enabledIndices[nextPos]
    const targetScope = targetIndex !== undefined ? scopes[targetIndex] : undefined
    if (!targetScope || targetIndex === undefined) return
    event.preventDefault()
    selectScope(targetScope.id, false)
    scopeTabRefs.current[targetIndex]?.focus()
  }

  let runningOptionIndex = 0

  const headerElement = (
    <div
      data-slot="header"
      className={cx(!unstyled && 'kumi-cmd-header', classNames?.header) || undefined}
    >
      <Search
        size={15}
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-cmd-search-icon') || undefined}
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={hasResults}
        aria-autocomplete="list"
        aria-controls={hasResults ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-label={labels.searchLabel}
        aria-busy={loading || undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={query}
        placeholder={placeholderText}
        data-slot="input"
        className={cx(!unstyled && 'kumi-cmd-input', classNames?.input) || undefined}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveItemId(null)
        }}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false
        }}
        onKeyDown={handleInputKeyDown}
      />
      {query.length > 0 ? (
        <button
          type="button"
          aria-label={labels.clearSearch}
          data-slot="clear-button"
          className={cx(!unstyled && 'kumi-cmd-clear', classNames?.clearButton) || undefined}
          onClick={() => {
            setQuery('')
            setActiveItemId(null)
            inputRef.current?.focus()
          }}
        >
          <X size={13} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )

  const scopeBarElement =
    showScopeBar && scopes ? (
      <div
        role="radiogroup"
        aria-label={labels.scopeBarLabel}
        data-slot="scope-bar"
        className={cx(!unstyled && 'kumi-cmd-scope-bar', classNames?.scopeBar) || undefined}
        onKeyDown={handleScopeBarKeyDown}
      >
        {scopes.map((scope, idx) => {
          const isActive = scope.id === resolvedActiveScope
          return (
            <button
              key={scope.id}
              ref={(el) => {
                scopeTabRefs.current[idx] = el
              }}
              type="button"
              role="radio"
              disabled={scope.disabled}
              aria-checked={isActive}
              tabIndex={isActive ? 0 : -1}
              data-slot="scope-tab"
              data-active={isActive ? '' : undefined}
              className={cx(!unstyled && 'kumi-cmd-scope-tab', classNames?.scopeTab) || undefined}
              onMouseDown={(event) => {
                if (event.button === 0) event.preventDefault()
              }}
              onClick={() => selectScope(scope.id, true)}
            >
              {scope.icon ? (
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-cmd-scope-icon') || undefined}
                >
                  {scope.icon}
                </span>
              ) : null}
              <span>{scope.label}</span>
              {scope.badge !== undefined ? (
                <span className={cx(!unstyled && 'kumi-cmd-scope-badge') || undefined}>
                  {scope.badge}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    ) : null

  const surfaceContent = (
    <div
      {...rest}
      ref={ref}
      role={mode === 'inline' ? (rest.role ?? 'search') : rest.role}
      aria-label={
        mode === 'inline'
          ? (ariaLabel ?? (ariaLabelledBy ? undefined : labels.dialogTitle))
          : undefined
      }
      aria-labelledby={mode === 'inline' ? ariaLabelledBy : undefined}
      aria-describedby={mode === 'inline' ? ariaDescribedBy : undefined}
      dir={stampedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-slot="root"
      data-mode={mode}
      data-placement={placement}
      data-input-position={inputPosition}
      data-has-preview={hasPreviewPane ? '' : undefined}
      style={style}
      className={cx(!unstyled && 'kumi-cmd', classNames?.root, className) || undefined}
      onKeyDown={(event) => {
        rest.onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
          return
        }
        if (
          event.key === 'Tab' &&
          event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          showScopeBar
        ) {
          event.preventDefault()
          cycleScope(event.shiftKey ? -1 : 1)
          return
        }
        if (event.key === 'Escape') {
          if (trail.length > 0) {
            event.preventDefault()
            event.stopPropagation()
            popPage()
          } else if (mode === 'inline' && query.length > 0) {
            event.preventDefault()
            setQuery('')
            setActiveItemId(null)
          }
        }
      }}
    >
      {/* Top Indeterminate Async Loading Hairline */}
      {loading ? (
        <div
          role="progressbar"
          aria-label={labels.loadingLabel}
          className={cx(!unstyled && 'kumi-cmd-loading-bar') || undefined}
        />
      ) : null}

      {/* Breadcrumb Trail for Nested Sub-Pages */}
      {trail.length > 0 ? (
        <nav
          aria-label={labels.rootBreadcrumb}
          data-slot="breadcrumbs"
          className={cx(!unstyled && 'kumi-cmd-breadcrumbs', classNames?.breadcrumbs) || undefined}
        >
          <button
            type="button"
            aria-label={labels.back}
            className={cx(!unstyled && 'kumi-cmd-back-btn') || undefined}
            onClick={popPage}
          >
            <ArrowLeft
              size={12.5}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-cmd-dir-icon') || undefined}
            />
          </button>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-cmd-crumb') || undefined}
            onClick={() => jumpToPageDepth(0)}
          >
            {labels.rootBreadcrumb}
          </button>
          {trail.map((page, idx) => {
            const isCurrent = idx === trail.length - 1
            return (
              <span key={page.id} className={cx(!unstyled && 'kumi-cmd-crumb-seg') || undefined}>
                <ChevronRight
                  size={11}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-cmd-crumb-sep') || undefined}
                />
                {isCurrent ? (
                  <span
                    aria-current="page"
                    className={cx(!unstyled && 'kumi-cmd-crumb-current') || undefined}
                  >
                    {page.title}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-cmd-crumb') || undefined}
                    onClick={() => jumpToPageDepth(idx + 1)}
                  >
                    {page.title}
                  </button>
                )}
              </span>
            )
          })}
        </nav>
      ) : null}

      {/* Search Combobox Header (Top position) */}
      {inputPosition === 'top' ? headerElement : null}

      {/* Results List (+ Optional Split Preview Pane) */}
      <div
        data-slot="body"
        className={cx(!unstyled && 'kumi-cmd-body', classNames?.body) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-cmd-list-wrap') || undefined}>
          {!hasResults ? (
            loading ? (
              <div
                role="status"
                aria-live="polite"
                aria-label={labels.loadingLabel}
                data-slot="empty-state"
                data-loading=""
                className={cx(!unstyled && 'kumi-cmd-empty', classNames?.emptyState) || undefined}
              >
                <Loader2
                  size={18}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-cmd-spinner') || undefined}
                />
              </div>
            ) : (
              <div
                role="status"
                data-slot="empty-state"
                className={cx(!unstyled && 'kumi-cmd-empty', classNames?.emptyState) || undefined}
              >
                {emptyState ?? (
                  <div className={cx(!unstyled && 'kumi-cmd-empty-inner') || undefined}>
                    <p className={cx(!unstyled && 'kumi-cmd-empty-title') || undefined}>
                      {labels.emptyTitle}
                    </p>
                    <p className={cx(!unstyled && 'kumi-cmd-empty-desc') || undefined}>
                      {labels.emptyDescription}
                    </p>
                    {query.trim().length > 0 ? (
                      <button
                        type="button"
                        className={cx(!unstyled && 'kumi-cmd-empty-btn') || undefined}
                        onClick={() => {
                          setQuery('')
                          setActiveItemId(null)
                          inputRef.current?.focus()
                        }}
                      >
                        {labels.clearSearch}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            )
          ) : (
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={labels.resultsLabel}
              data-slot="list"
              className={cx(!unstyled && 'kumi-cmd-list', classNames?.list) || undefined}
            >
              {rankedGroups.map((group, groupIdx) => {
                const headingId =
                  group.name.length > 0 ? `${instanceId}-grp-${groupIdx}` : undefined
                return (
                  <div
                    key={group.name || `group-${groupIdx}`}
                    role={headingId ? 'group' : undefined}
                    aria-labelledby={headingId}
                    data-slot="group"
                    className={cx(!unstyled && 'kumi-cmd-group', classNames?.group) || undefined}
                  >
                    {group.name.length > 0 ? (
                      <div
                        id={headingId}
                        role="presentation"
                        data-slot="group-heading"
                        className={
                          cx(!unstyled && 'kumi-cmd-group-heading', classNames?.groupHeading) ||
                          undefined
                        }
                      >
                        {group.name}
                      </div>
                    ) : null}

                    {group.entries.map((entry) => {
                      const optIdx = runningOptionIndex
                      runningOptionIndex += 1
                      const { item, labelRanges, subtitleRanges } = entry
                      const isActive = optIdx === activeIndex
                      const hasSubpage = Boolean(item.children && item.children.length > 0)
                      const labelChunks = splitTextByRanges(item.label, labelRanges)
                      const subtitleChunks = item.subtitle
                        ? splitTextByRanges(item.subtitle, subtitleRanges)
                        : null

                      return (
                        <div
                          key={item.id}
                          ref={getOptionRef(optIdx)}
                          id={buildOptionDomId(instanceId, pageKey, item.id, optIdx)}
                          role="option"
                          aria-selected={isActive}
                          aria-disabled={item.disabled || undefined}
                          data-slot="item"
                          data-active={isActive ? '' : undefined}
                          data-disabled={item.disabled ? '' : undefined}
                          className={
                            cx(!unstyled && 'kumi-cmd-item', classNames?.item) || undefined
                          }
                          onMouseDown={(event) => {
                            event.preventDefault()
                          }}
                          onPointerMove={(event) => handleOptionPointerMove(event, entry)}
                          onClick={() => executeItem(item)}
                        >
                          {item.icon ? (
                            <span
                              aria-hidden="true"
                              data-slot="item-icon"
                              className={
                                cx(!unstyled && 'kumi-cmd-item-icon', classNames?.itemIcon) ||
                                undefined
                              }
                            >
                              {item.icon}
                            </span>
                          ) : null}

                          <div className={cx(!unstyled && 'kumi-cmd-item-text') || undefined}>
                            <span
                              data-slot="item-label"
                              className={
                                cx(!unstyled && 'kumi-cmd-item-label', classNames?.itemLabel) ||
                                undefined
                              }
                            >
                              {labelChunks.map((chunk, cIdx) =>
                                chunk.matched ? (
                                  <mark
                                    key={cIdx}
                                    className={cx(!unstyled && 'kumi-cmd-mark') || undefined}
                                  >
                                    {chunk.text}
                                  </mark>
                                ) : (
                                  <span key={cIdx}>{chunk.text}</span>
                                )
                              )}
                            </span>

                            {subtitleChunks ? (
                              <span
                                data-slot="item-subtitle"
                                className={
                                  cx(
                                    !unstyled && 'kumi-cmd-item-subtitle',
                                    classNames?.itemSubtitle
                                  ) || undefined
                                }
                              >
                                {subtitleChunks.map((chunk, cIdx) =>
                                  chunk.matched ? (
                                    <mark
                                      key={cIdx}
                                      className={cx(!unstyled && 'kumi-cmd-mark') || undefined}
                                    >
                                      {chunk.text}
                                    </mark>
                                  ) : (
                                    <span key={cIdx}>{chunk.text}</span>
                                  )
                                )}
                              </span>
                            ) : null}
                          </div>

                          <div className={cx(!unstyled && 'kumi-cmd-item-trailing') || undefined}>
                            {item.badge !== undefined ? (
                              <span className={cx(!unstyled && 'kumi-cmd-item-badge') || undefined}>
                                {item.badge}
                              </span>
                            ) : null}

                            {item.shortcut && item.shortcut.length > 0 ? (
                              <span
                                aria-hidden="true"
                                data-slot="shortcut"
                                className={
                                  cx(!unstyled && 'kumi-cmd-shortcut', classNames?.shortcut) ||
                                  undefined
                                }
                              >
                                {item.shortcut.map((keycap, kIdx) => (
                                  <kbd
                                    key={`${keycap}-${kIdx}`}
                                    className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}
                                  >
                                    {keycap}
                                  </kbd>
                                ))}
                              </span>
                            ) : null}

                            {hasSubpage ? (
                              <ChevronRight
                                size={13}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-cmd-subpage-chevron') || undefined}
                              />
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {hasPreviewPane ? (
          <div
            data-slot="preview"
            className={cx(!unstyled && 'kumi-cmd-preview', classNames?.preview) || undefined}
          >
            {previewNode}
          </div>
        ) : null}
      </div>

      {/* Search Combobox Header (Bottom position for bottom-docked command trays) */}
      {inputPosition === 'bottom' ? headerElement : null}

      {/* Independent Scope Menu Bar when custom footer or footer={false} is active (never swallowed by footer) */}
      {scopeBarElement && footer !== true ? (
        <div
          data-slot="scope-bar-wrap"
          className={cx(!unstyled && 'kumi-cmd-scope-row') || undefined}
        >
          {scopeBarElement}
        </div>
      ) : null}

      {/* Bottom Scope Menu Bar or Minimal Keyboard Hints Footer */}
      {footer !== false ? (
        <div
          data-slot="footer"
          className={cx(!unstyled && 'kumi-cmd-footer', classNames?.footer) || undefined}
        >
          {footer === true ? (
            scopeBarElement ? (
              <>
                {scopeBarElement}
                <div
                  data-slot="footer-end"
                  className={
                    cx(!unstyled && 'kumi-cmd-footer-end', classNames?.footerEnd) || undefined
                  }
                >
                  {footerEnd ?? (
                    <>
                      <span className={cx(!unstyled && 'kumi-cmd-hint') || undefined}>
                        <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>
                          <CornerDownLeft size={10} aria-hidden="true" />
                        </kbd>
                        <span>{labels.selectHint}</span>
                      </span>
                      {showEscFooterHint ? (
                        <span className={cx(!unstyled && 'kumi-cmd-hint') || undefined}>
                          <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>Esc</kbd>
                          <span>
                            {trail.length > 0
                              ? labels.backHint
                              : mode === 'inline'
                                ? labels.clearSearch
                                : labels.closeHint}
                          </span>
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className={cx(!unstyled && 'kumi-cmd-hints') || undefined}>
                  <span className={cx(!unstyled && 'kumi-cmd-hint') || undefined}>
                    <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>↑</kbd>
                    <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>↓</kbd>
                    <span>{labels.navigateHint}</span>
                  </span>
                  <span className={cx(!unstyled && 'kumi-cmd-hint') || undefined}>
                    <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>
                      <CornerDownLeft size={10} aria-hidden="true" />
                    </kbd>
                    <span>{labels.selectHint}</span>
                  </span>
                </div>
                {footerEnd ? (
                  <div
                    data-slot="footer-end"
                    className={
                      cx(!unstyled && 'kumi-cmd-footer-end', classNames?.footerEnd) || undefined
                    }
                  >
                    {footerEnd}
                  </div>
                ) : showEscFooterHint ? (
                  <span className={cx(!unstyled && 'kumi-cmd-hint') || undefined}>
                    <kbd className={cx(!unstyled && 'kumi-cmd-kbd') || undefined}>Esc</kbd>
                    <span>
                      {trail.length > 0
                        ? labels.backHint
                        : mode === 'inline'
                          ? labels.clearSearch
                          : labels.closeHint}
                    </span>
                  </span>
                ) : null}
              </>
            )
          ) : (
            footer
          )}
        </div>
      ) : null}
    </div>
  )

  const wrapDirection = (node: ReactNode): ReactNode =>
    explicitDir ? <DirectionAdapter direction={explicitDir}>{node}</DirectionAdapter> : node

  if (mode === 'inline') {
    return wrapDirection(surfaceContent)
  }

  return wrapDirection(
    <ModalOverlayAdapter
      open={isOpen}
      onOpenChange={(nextOpen, details) => {
        if (!nextOpen && details.reason === 'escape-key') {
          if (isComposingRef.current) {
            details.cancel()
            return
          }
          if (pageDepthRef.current > 0) {
            details.cancel()
            popPage()
            return
          }
        }
        setOpen(nextOpen)
      }}
      title={labels.dialogTitle}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      ariaDescribedBy={ariaDescribedBy}
      initialFocus={inputRef}
      unstyled={unstyled}
      backdropClassName={cx(!unstyled && 'kumi-cmd-backdrop', classNames?.backdrop) || undefined}
      viewportClassName={
        cx(
          !unstyled && 'kumi-cmd-viewport',
          !unstyled && placement === 'center' && 'kumi-cmd-viewport-center',
          !unstyled && placement === 'bottom' && 'kumi-cmd-viewport-bottom',
          classNames?.viewport
        ) || undefined
      }
      popupClassName={
        cx(
          !unstyled && 'kumi-cmd-popup',
          !unstyled && placement === 'bottom' && 'kumi-cmd-popup-bottom',
          !unstyled && hasPreviewPane && 'kumi-cmd-popup-wide',
          classNames?.popup
        ) || undefined
      }
    >
      {surfaceContent}
    </ModalOverlayAdapter>
  )
}

function buildOptionDomId(
  instanceId: string,
  pageKey: string,
  itemId: string,
  optIdx: number
): string {
  const safeId = `${pageKey}_${itemId}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  return `${instanceId}-opt-${optIdx}-${safeId}`
}

function resolvePageTrail(
  rootItems: readonly CommandItem[],
  pageIds: readonly string[]
): {
  readonly trail: readonly ResolvedPage[]
  readonly activeItems: readonly CommandItem[]
  readonly activePage: ResolvedPage | null
} {
  const trail: ResolvedPage[] = []
  let currentItems = rootItems

  for (const pageId of pageIds) {
    const match = currentItems.find(
      (item) => item.id === pageId && item.children && item.children.length > 0
    )
    if (!match || !match.children) break
    const page: ResolvedPage = {
      id: match.id,
      title: match.pageTitle ?? match.label,
      placeholder: match.pagePlaceholder,
      items: match.children
    }
    trail.push(page)
    currentItems = match.children
  }

  return {
    trail,
    activeItems: currentItems,
    activePage: trail[trail.length - 1] ?? null
  }
}

function findNextEnabledIndex(
  entries: readonly RankedCommandEntry[],
  fromIndex: number,
  step: 1 | -1
): number {
  if (entries.length === 0) return -1
  for (let offset = 1; offset <= entries.length; offset += 1) {
    const idx = (fromIndex + step * offset + entries.length) % entries.length
    if (!entries[idx]?.item.disabled) return idx
  }
  return -1
}

function findClampedEnabledIndex(
  entries: readonly RankedCommandEntry[],
  target: number,
  direction: 'down' | 'up'
): number {
  if (entries.length === 0) return -1
  if (!entries[target]?.item.disabled) return target
  if (direction === 'down') {
    for (let i = target; i < entries.length; i += 1) {
      if (!entries[i]?.item.disabled) return i
    }
    return findLastEnabledIndex(entries)
  }
  for (let i = target; i >= 0; i -= 1) {
    if (!entries[i]?.item.disabled) return i
  }
  return findFirstEnabledIndex(entries)
}

function findFirstEnabledIndex(entries: readonly RankedCommandEntry[]): number {
  return entries.findIndex((entry) => !entry.item.disabled)
}

function collectDeclaredScopes(items: readonly CommandItem[]): ReadonlySet<string> {
  const scopes = new Set<string>()
  const visit = (list: readonly CommandItem[]): void => {
    for (const item of list) {
      if (item.scope !== undefined) {
        scopes.add(item.scope)
      }
      if (item.children && item.children.length > 0) {
        visit(item.children)
      }
    }
  }
  visit(items)
  return scopes
}

function isUnfilteredScope(
  scopeId: string,
  scopes: readonly CommandPaletteScope[],
  allDeclaredScopes: ReadonlySet<string>
): boolean {
  if (scopeId === '' || scopeId === 'all' || scopeId === '*') return true
  const firstScope = scopes[0]
  if (
    firstScope &&
    scopeId === firstScope.id &&
    !allDeclaredScopes.has(firstScope.id) &&
    scopes.some((s, idx) => idx > 0 && allDeclaredScopes.has(s.id))
  ) {
    return true
  }
  return false
}

function findLastEnabledIndex(entries: readonly RankedCommandEntry[]): number {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (!entries[i]?.item.disabled) return i
  }
  return -1
}
