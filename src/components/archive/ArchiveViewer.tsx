// ZIP archive directory tree browser with Zip-Slip & streaming bomb protection and lazy single-entry onOpenResource extraction.
import {
  AlertCircle,
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Lock,
  Search,
  X
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  IconButtonAdapter,
  ModalOverlayAdapter,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import {
  copyToArrayBuffer,
  createViewerRegistry,
  FileViewer,
  formatBytes,
  isAbortError,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource
} from '../viewer/index.js'
import {
  extractArchiveEntry,
  readArchiveIndex,
  type ArchiveDirectoryIndex,
  type ArchiveTreeNode,
  type ExtractedArchiveEntry
} from './archive.js'

export interface ArchiveViewerLabels {
  readonly summary: (totalFiles: number, totalFolders: number, totalSize: string) => string
  readonly filterLabel: string
  readonly filterPlaceholder: string
  readonly dismissError: string
  readonly treeLabel: (archiveName: string) => string
  readonly noMatches: string
  readonly emptyArchive: string
  readonly encryptedEntry: string
  readonly extracting: string
}

export const DEFAULT_ARCHIVE_VIEWER_LABELS: ArchiveViewerLabels = {
  summary: (totalFiles, totalFolders, totalSize) => {
    const filesText = `${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}`
    const foldersText =
      totalFolders > 0 ? ` · ${totalFolders} ${totalFolders === 1 ? 'folder' : 'folders'}` : ''
    return `${filesText}${foldersText} · ${totalSize}`
  },
  filterLabel: 'Filter archive entries',
  filterPlaceholder: 'Filter entries...',
  dismissError: 'Dismiss error',
  treeLabel: (archiveName) => `Archive contents of ${archiveName}`,
  noMatches: 'No archive entries match your filter.',
  emptyArchive: 'This archive is empty.',
  encryptedEntry: 'Encrypted entry',
  extracting: 'Extracting...'
}

export interface ArchiveViewerOptions {
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  readonly maxEntryExtractBytes?: number
  /** Folder depth expanded by default (defaults to 1, expanding top-level folders). */
  readonly defaultExpandedDepth?: number
  /** Optional label overrides for archive-specific UI copy and ARIA labels. */
  readonly labels?: Partial<ArchiveViewerLabels>
}

export interface ArchiveViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<ArchiveViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & ArchiveViewerLabels>
}

export interface ArchiveDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: ArchiveViewerOptions
}

interface ArchiveLoadState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly bytes: Uint8Array | null
  readonly index: ArchiveDirectoryIndex | null
  readonly error?: Error
}

interface FlattenedVisibleNode {
  readonly node: ArchiveTreeNode
  readonly depth: number
  readonly matched: boolean
  readonly posInSet: number
  readonly setSize: number
}

const EMPTY_STRING_SET: ReadonlySet<string> = new Set()
const DOWNLOAD_URL_REVOKE_DELAY_MS = 10_000

const ArchiveStandaloneOptionsContext = createContext<ArchiveViewerOptions | null>(null)

function ArchiveStandaloneDocument({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(ArchiveStandaloneOptionsContext)
  return <ArchiveDocument context={context} options={options ?? undefined} />
}

/**
 * Standalone ZIP archive browser sharing the full FileViewer chrome, two-stage loading, find bar, and lazy entry extraction.
 */
export function ArchiveViewer({
  source,
  name = 'archive.zip',
  size,
  maxUncompressedBytes,
  maxCompressionRatio,
  maxEntryCount,
  maxEntryExtractBytes,
  defaultExpandedDepth = 1,
  labels,
  ...viewerProps
}: ArchiveViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/zip',
      extension: 'zip',
      size,
      source
    }),
    [name, size, source]
  )

  const archiveLabels = useMemo<Partial<ArchiveViewerLabels> | undefined>(
    () =>
      labels?.summary !== undefined ||
      labels?.filterLabel !== undefined ||
      labels?.filterPlaceholder !== undefined ||
      labels?.dismissError !== undefined ||
      labels?.treeLabel !== undefined ||
      labels?.noMatches !== undefined ||
      labels?.emptyArchive !== undefined ||
      labels?.encryptedEntry !== undefined ||
      labels?.extracting !== undefined
        ? {
            summary: labels.summary,
            filterLabel: labels.filterLabel,
            filterPlaceholder: labels.filterPlaceholder,
            dismissError: labels.dismissError,
            treeLabel: labels.treeLabel,
            noMatches: labels.noMatches,
            emptyArchive: labels.emptyArchive,
            encryptedEntry: labels.encryptedEntry,
            extracting: labels.extracting
          }
        : undefined,
    [
      labels?.dismissError,
      labels?.emptyArchive,
      labels?.encryptedEntry,
      labels?.extracting,
      labels?.filterLabel,
      labels?.filterPlaceholder,
      labels?.noMatches,
      labels?.summary,
      labels?.treeLabel
    ]
  )

  const options = useMemo<ArchiveViewerOptions>(
    () => ({
      maxUncompressedBytes,
      maxCompressionRatio,
      maxEntryCount,
      maxEntryExtractBytes,
      defaultExpandedDepth,
      labels: archiveLabels
    }),
    [
      archiveLabels,
      defaultExpandedDepth,
      maxCompressionRatio,
      maxEntryCount,
      maxEntryExtractBytes,
      maxUncompressedBytes
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:archive-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        find: true,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <ArchiveStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [])

  return (
    <ArchiveStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} labels={labels} resource={resource} registry={registry} />
    </ArchiveStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal ZIP directory tree browser rendered inside FileViewer (used by both ArchiveViewer and archiveViewerPlugin).
 */
export function ArchiveDocument({ context, options }: ArchiveDocumentProps): ReactNode {
  const {
    resource,
    resolvedSource,
    findOpen,
    findQuery,
    findCaseSensitive,
    onOpenResource,
    labels,
    unstyled
  } = context
  const { dir } = useKumi()
  const stageControls = useViewerStageControls()

  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const maxEntryExtractBytes = options?.maxEntryExtractBytes
  const defaultExpandedDepth = options?.defaultExpandedDepth ?? 1
  const archiveLabels = useMemo(() => mergeArchiveViewerLabels(options?.labels), [options?.labels])

  const [loadState, setLoadState] = useState<ArchiveLoadState | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<ReadonlySet<string>>(EMPTY_STRING_SET)
  const [filterText, setFilterText] = useState('')
  const [extractingPath, setExtractingPath] = useState<string | null>(null)
  const [extractError, setExtractError] = useState<string | null>(null)
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const [selectedEntry, setSelectedEntry] = useState<{
    readonly node: ArchiveTreeNode
    readonly extracted?: ExtractedArchiveEntry
  } | null>(null)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)

  const extractAbortRef = useRef<AbortController | null>(null)
  const treeRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const defaultExpandedDepthRef = useRef(defaultExpandedDepth)

  useEffect(() => {
    defaultExpandedDepthRef.current = defaultExpandedDepth
  }, [defaultExpandedDepth])

  useEffect(() => {
    if (findOpen) {
      setFilterText('')
    }
  }, [findOpen])

  useEffect(() => {
    extractAbortRef.current?.abort()
    extractAbortRef.current = null
    setFilterText('')
    setExtractingPath(null)
    setExtractError(null)
    setFocusedPath(null)
    setSelectedEntry(null)

    const controller = new AbortController()
    let active = true

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const index = await readArchiveIndex(bytes, {
          maxUncompressedBytes,
          maxCompressionRatio,
          maxEntryCount,
          signal: controller.signal
        })

        if (!active || controller.signal.aborted) return
        setLoadState({ source: resolvedSource, bytes, index })
        setExpandedFolders(
          collectInitialExpandedFolders(index.tree, defaultExpandedDepthRef.current)
        )
        setExtractingPath(null)
        setExtractError(null)
        setFocusedPath(null)
        setSelectedEntry(null)
      } catch (err: unknown) {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        // Why: Normalize archive parsing/security errors into Error objects for FileViewer's error state.
        const error = err instanceof Error ? err : new Error(String(err))
        setLoadState({ source: resolvedSource, bytes: null, index: null, error })
      }
    }

    void run()

    return () => {
      active = false
      controller.abort()
      extractAbortRef.current?.abort()
      extractAbortRef.current = null
      setExtractingPath(null)
    }
  }, [maxCompressionRatio, maxEntryCount, maxUncompressedBytes, resolvedSource])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const archiveBytes = isCurrent ? loadState.bytes : null
  const archiveIndex = isCurrent ? loadState.index : null
  const loadError = isCurrent ? loadState.error : undefined

  useViewerStatus(loadError ? 'error' : archiveIndex ? 'ready' : 'loading', loadError)

  const activeQuery = findOpen ? findQuery : filterText.trim()
  const activeCaseSensitive = findOpen ? findCaseSensitive : false

  const visibleNodes = useMemo<readonly FlattenedVisibleNode[]>(() => {
    if (!archiveIndex) return []
    return flattenArchiveTree(archiveIndex.tree, expandedFolders, activeQuery, activeCaseSensitive)
  }, [activeCaseSensitive, activeQuery, archiveIndex, expandedFolders])

  const matchedPaths = useMemo<readonly string[]>(() => {
    if (findQuery.length === 0) return []
    return visibleNodes.filter((item) => item.matched).map((item) => item.node.path)
  }, [findQuery.length, visibleNodes])

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [findQuery, findCaseSensitive, archiveIndex])

  const clampedMatchIdx =
    matchedPaths.length > 0
      ? ((activeMatchIdx % matchedPaths.length) + matchedPaths.length) % matchedPaths.length
      : 0
  const activeMatchedPath = matchedPaths.length > 0 ? (matchedPaths[clampedMatchIdx] ?? null) : null

  useEffect(() => {
    if (!activeMatchedPath) return
    setFocusedPath(activeMatchedPath)
    const activeRow = treeRef.current?.querySelector<HTMLElement>('[data-find-active]')
    if (activeRow && typeof activeRow.scrollIntoView === 'function') {
      activeRow.scrollIntoView({ block: 'nearest' })
    }
  }, [activeMatchedPath])

  const effectiveFocusedPath = useMemo(() => {
    if (focusedPath && visibleNodes.some((item) => item.node.path === focusedPath)) {
      return focusedPath
    }
    return visibleNodes[0]?.node.path ?? null
  }, [focusedPath, visibleNodes])

  const handleNextMatch = useCallback(() => {
    if (matchedPaths.length === 0) return
    setActiveMatchIdx((prev) => (prev + 1) % matchedPaths.length)
  }, [matchedPaths.length])

  const handlePreviousMatch = useCallback(() => {
    if (matchedPaths.length === 0) return
    setActiveMatchIdx((prev) => (prev - 1 + matchedPaths.length) % matchedPaths.length)
  }, [matchedPaths.length])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: matchedPaths.length > 0 ? clampedMatchIdx + 1 : 0,
          totalMatches: matchedPaths.length,
          onNext: handleNextMatch,
          onPrevious: handlePreviousMatch
        }
      : null
  )

  const toggleFolder = useCallback((folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folderPath)) {
        next.delete(folderPath)
      } else {
        next.add(folderPath)
      }
      return next
    })
  }, [])

  const focusRowByPath = useCallback((path: string) => {
    setFocusedPath(path)
    rowRefs.current.get(path)?.focus()
  }, [])

  const handleActivateFile = useCallback(
    async (node: ArchiveTreeNode) => {
      if (!archiveBytes || node.kind !== 'file') {
        return
      }
      extractAbortRef.current?.abort()
      const controller = new AbortController()
      extractAbortRef.current = controller

      setExtractingPath(node.path)
      setExtractError(null)

      try {
        const extracted = await extractArchiveEntry(archiveBytes, node.path, {
          maxUncompressedBytes,
          maxCompressionRatio,
          maxEntryCount,
          maxEntryExtractBytes,
          signal: controller.signal
        })

        if (extractAbortRef.current !== controller || controller.signal.aborted) return
        extractAbortRef.current = null
        setExtractingPath(null)

        if (onOpenResource) {
          const childResource: ViewerResource = {
            id: `${resource.id ?? resource.name}::${extracted.path}`,
            name: extracted.name,
            extension: extracted.extension || undefined,
            mimeType: extracted.mimeType,
            size: extracted.bytes.byteLength,
            source: { kind: 'bytes', bytes: extracted.bytes },
            meta: {
              archiveName: resource.name,
              archivePath: extracted.path
            }
          }
          onOpenResource(childResource)
        } else {
          setSelectedEntry({ node, extracted })
        }
      } catch (err: unknown) {
        // Why: Ignore superseded/aborted extractions and surface single-entry extraction/security failures inline without crashing the archive tree browser.
        if (
          extractAbortRef.current !== controller ||
          controller.signal.aborted ||
          isAbortError(err)
        ) {
          return
        }
        extractAbortRef.current = null
        setExtractingPath(null)
        setExtractError(err instanceof Error ? err.message : String(err))
      }
    },
    [
      archiveBytes,
      maxCompressionRatio,
      maxEntryCount,
      maxEntryExtractBytes,
      maxUncompressedBytes,
      onOpenResource,
      resource.id,
      resource.name
    ]
  )

  const handleTreeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>, rowIndex: number) => {
      const current = visibleNodes[rowIndex]
      if (!current) return
      const { node, depth } = current
      const isFolder = node.kind === 'folder'
      const isExpanded = isFolder && (activeQuery.length > 0 || expandedFolders.has(node.path))
      const effectiveDir = resolveEffectiveDirection(event.currentTarget, dir)
      const expandKey = effectiveDir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
      const collapseKey = effectiveDir === 'rtl' ? 'ArrowRight' : 'ArrowLeft'

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (extractingPath === node.path) return
        if (isFolder) {
          toggleFolder(node.path)
        } else {
          void handleActivateFile(node)
        }
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        const next = visibleNodes[Math.min(visibleNodes.length - 1, rowIndex + 1)]
        if (next) focusRowByPath(next.node.path)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        const prev = visibleNodes[Math.max(0, rowIndex - 1)]
        if (prev) focusRowByPath(prev.node.path)
        return
      }
      if (event.key === 'Home') {
        event.preventDefault()
        const first = visibleNodes[0]
        if (first) focusRowByPath(first.node.path)
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        const last = visibleNodes[visibleNodes.length - 1]
        if (last) focusRowByPath(last.node.path)
        return
      }
      if (event.key === expandKey) {
        if (isFolder && !isExpanded) {
          event.preventDefault()
          toggleFolder(node.path)
        } else if (isFolder && isExpanded) {
          const firstChild = visibleNodes[rowIndex + 1]
          if (firstChild && firstChild.depth > depth) {
            event.preventDefault()
            focusRowByPath(firstChild.node.path)
          }
        }
        return
      }
      if (event.key === collapseKey) {
        if (isFolder && isExpanded && activeQuery.length === 0) {
          event.preventDefault()
          toggleFolder(node.path)
        } else if (depth > 0) {
          for (let i = rowIndex - 1; i >= 0; i -= 1) {
            const candidate = visibleNodes[i]
            if (candidate && candidate.depth === depth - 1) {
              event.preventDefault()
              focusRowByPath(candidate.node.path)
              break
            }
          }
        }
      }
    },
    [
      activeQuery.length,
      dir,
      expandedFolders,
      extractingPath,
      focusRowByPath,
      handleActivateFile,
      toggleFolder,
      visibleNodes
    ]
  )

  const handleDownloadSelected = useCallback(() => {
    if (!selectedEntry?.extracted) return
    const { bytes, name } = selectedEntry.extracted
    const blob = new Blob([copyToArrayBuffer(bytes)], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = sanitizeDownloadFilename(name)
    anchor.click()
    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, DOWNLOAD_URL_REVOKE_DELAY_MS)
  }, [selectedEntry])

  if (!archiveIndex || loadError) {
    return null
  }

  const renderTreeBody = () => (
    <div data-slot="archive-viewer" className={cx(!unstyled && 'kumi-archive-viewer') || undefined}>
      <div
        data-slot="archive-header"
        className={cx(!unstyled && 'kumi-archive-header') || undefined}
      >
        <div className={cx(!unstyled && 'kumi-archive-summary') || undefined}>
          <Archive size={14} aria-hidden="true" />
          <span>
            {archiveLabels.summary(
              archiveIndex.totalFiles,
              archiveIndex.totalFolders,
              formatBytes(archiveIndex.totalUncompressedBytes)
            )}
          </span>
        </div>

        {!findOpen ? (
          <label className={cx(!unstyled && 'kumi-archive-filter') || undefined}>
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              aria-label={archiveLabels.filterLabel}
              placeholder={archiveLabels.filterPlaceholder}
              value={filterText}
              className={cx(!unstyled && 'kumi-archive-filter-input') || undefined}
              onChange={(event) => {
                setFilterText(event.currentTarget.value)
              }}
            />
          </label>
        ) : null}
      </div>

      {extractError ? (
        <div
          role="alert"
          data-slot="archive-extract-error"
          className={cx(!unstyled && 'kumi-archive-alert') || undefined}
        >
          <AlertCircle size={15} aria-hidden="true" />
          <span>{extractError}</span>
          <button
            type="button"
            aria-label={archiveLabels.dismissError}
            className={cx(!unstyled && 'kumi-archive-alert-close') || undefined}
            onClick={() => {
              setExtractError(null)
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div
        ref={treeRef}
        role="tree"
        aria-label={archiveLabels.treeLabel(resource.name)}
        data-slot="archive-tree"
        className={cx(!unstyled && 'kumi-archive-tree') || undefined}
      >
        {visibleNodes.length === 0 ? (
          <p className={cx(!unstyled && 'kumi-archive-empty') || undefined}>
            {activeQuery.length > 0 ? archiveLabels.noMatches : archiveLabels.emptyArchive}
          </p>
        ) : (
          visibleNodes.map(({ node, depth, matched, posInSet, setSize }, rowIndex) => {
            const isFolder = node.kind === 'folder'
            const isExpanded =
              isFolder && (activeQuery.length > 0 || expandedFolders.has(node.path))
            const isExtracting = extractingPath === node.path
            const isSelected = selectedEntry?.node.path === node.path
            const isActiveMatch = activeMatchedPath === node.path
            const isRovingTabStop = node.path === effectiveFocusedPath

            return (
              <div
                key={node.path}
                ref={(el) => {
                  if (el) {
                    rowRefs.current.set(node.path, el)
                  } else {
                    rowRefs.current.delete(node.path)
                  }
                }}
                role="treeitem"
                tabIndex={isRovingTabStop ? 0 : -1}
                aria-expanded={isFolder ? isExpanded : undefined}
                aria-selected={isSelected || isActiveMatch}
                aria-level={depth + 1}
                aria-setsize={setSize}
                aria-posinset={posInSet}
                aria-disabled={isExtracting ? true : undefined}
                aria-busy={isExtracting ? true : undefined}
                data-slot="archive-item"
                data-kind={node.kind}
                data-path={node.path}
                data-extracting={isExtracting ? '' : undefined}
                data-find-match={matched ? '' : undefined}
                data-find-active={isActiveMatch ? '' : undefined}
                className={cx(!unstyled && 'kumi-archive-row') || undefined}
                style={{ paddingInlineStart: `${10 + depth * 18}px` }}
                onFocus={() => {
                  setFocusedPath(node.path)
                }}
                onKeyDown={(event) => {
                  handleTreeKeyDown(event, rowIndex)
                }}
                onClick={() => {
                  setFocusedPath(node.path)
                  if (isExtracting) return
                  if (isFolder) {
                    toggleFolder(node.path)
                  } else {
                    void handleActivateFile(node)
                  }
                }}
              >
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-archive-chevron') || undefined}
                >
                  {isFolder ? (
                    isExpanded ? (
                      <ChevronDown size={14} aria-hidden="true" />
                    ) : (
                      <ChevronRight
                        size={14}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-archive-chevron-collapsed') || undefined}
                      />
                    )
                  ) : null}
                </span>

                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-archive-icon') || undefined}
                >
                  {isFolder ? (
                    isExpanded ? (
                      <FolderOpen size={15} aria-hidden="true" />
                    ) : (
                      <Folder size={15} aria-hidden="true" />
                    )
                  ) : (
                    <FileText size={15} aria-hidden="true" />
                  )}
                </span>

                <span className={cx(!unstyled && 'kumi-archive-name') || undefined}>
                  {node.name}
                </span>

                {node.encrypted ? (
                  <span
                    title={archiveLabels.encryptedEntry}
                    data-slot="archive-badge"
                    className={cx(!unstyled && 'kumi-archive-badge') || undefined}
                  >
                    <Lock size={11} aria-hidden="true" />
                    <span style={VISUALLY_HIDDEN_STYLE}>{archiveLabels.encryptedEntry}</span>
                  </span>
                ) : null}

                <span className={cx(!unstyled && 'kumi-archive-size') || undefined}>
                  {isExtracting ? (
                    <>
                      <Loader2
                        size={13}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-archive-spinner') || undefined}
                      />
                      <span
                        style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
                        className={cx(!unstyled && 'kumi-sr-only') || undefined}
                      >
                        {archiveLabels.extracting}
                      </span>
                    </>
                  ) : (
                    formatBytes(node.uncompressedSize)
                  )}
                </span>
              </div>
            )
          })
        )}
      </div>

      {selectedEntry ? (
        <div
          data-slot="archive-inspector"
          className={cx(!unstyled && 'kumi-archive-inspector') || undefined}
        >
          <div className={cx(!unstyled && 'kumi-archive-inspector-meta') || undefined}>
            <strong className={cx(!unstyled && 'kumi-archive-inspector-path') || undefined}>
              {selectedEntry.node.path}
            </strong>
            <span className={cx(!unstyled && 'kumi-archive-inspector-details') || undefined}>
              {`${formatBytes(selectedEntry.extracted?.bytes.byteLength ?? selectedEntry.node.uncompressedSize)}`}
              {selectedEntry.extracted ? ` · ${selectedEntry.extracted.mimeType}` : ''}
            </span>
          </div>
          {selectedEntry.extracted ? (
            <button
              type="button"
              className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
              onClick={handleDownloadSelected}
            >
              <Download size={14} aria-hidden="true" />
              <span>{labels.download}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )

  if (stageControls.fullscreenOpen) {
    return (
      <ModalOverlayAdapter
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={resource.name}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-archive-modal-popup') || undefined}
        viewportClassName={cx(!unstyled && 'kumi-lightbox-viewport') || undefined}
      >
        <div
          data-slot="archive-fullscreen-header"
          className={cx(!unstyled && 'kumi-lightbox-header') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-lightbox-title') || undefined}>
            {resource.name}
          </span>
          <IconButtonAdapter
            label={labels.exitFullscreen}
            icon={<X size={15} />}
            unstyled={unstyled}
            onClick={() => {
              stageControls.setFullscreenOpen(false)
            }}
          />
        </div>
        <div className={cx(!unstyled && 'kumi-archive-fullscreen-body') || undefined}>
          {renderTreeBody()}
        </div>
      </ModalOverlayAdapter>
    )
  }

  return renderTreeBody()
}

function mergeArchiveViewerLabels(overrides?: Partial<ArchiveViewerLabels>): ArchiveViewerLabels {
  if (!overrides) {
    return DEFAULT_ARCHIVE_VIEWER_LABELS
  }
  return {
    summary: overrides.summary ?? DEFAULT_ARCHIVE_VIEWER_LABELS.summary,
    filterLabel: overrides.filterLabel ?? DEFAULT_ARCHIVE_VIEWER_LABELS.filterLabel,
    filterPlaceholder:
      overrides.filterPlaceholder ?? DEFAULT_ARCHIVE_VIEWER_LABELS.filterPlaceholder,
    dismissError: overrides.dismissError ?? DEFAULT_ARCHIVE_VIEWER_LABELS.dismissError,
    treeLabel: overrides.treeLabel ?? DEFAULT_ARCHIVE_VIEWER_LABELS.treeLabel,
    noMatches: overrides.noMatches ?? DEFAULT_ARCHIVE_VIEWER_LABELS.noMatches,
    emptyArchive: overrides.emptyArchive ?? DEFAULT_ARCHIVE_VIEWER_LABELS.emptyArchive,
    encryptedEntry: overrides.encryptedEntry ?? DEFAULT_ARCHIVE_VIEWER_LABELS.encryptedEntry,
    extracting: overrides.extracting ?? DEFAULT_ARCHIVE_VIEWER_LABELS.extracting
  }
}

function resolveEffectiveDirection(
  el: HTMLElement | null,
  contextDir: 'ltr' | 'rtl'
): 'ltr' | 'rtl' {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return 'rtl'
    const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
    if (closestDir === 'rtl') return 'rtl'
    if (closestDir === 'ltr') return 'ltr'
  }
  return contextDir
}

function collectInitialExpandedFolders(
  nodes: readonly ArchiveTreeNode[],
  maxDepth: number
): ReadonlySet<string> {
  const expanded = new Set<string>()
  const walk = (list: readonly ArchiveTreeNode[], depth: number) => {
    if (depth >= maxDepth) return
    for (const node of list) {
      if (node.kind === 'folder') {
        expanded.add(node.path)
        walk(node.children, depth + 1)
      }
    }
  }
  walk(nodes, 0)
  return expanded
}

function flattenArchiveTree(
  nodes: readonly ArchiveTreeNode[],
  expandedFolders: ReadonlySet<string>,
  query: string,
  caseSensitive: boolean
): readonly FlattenedVisibleNode[] {
  const result: FlattenedVisibleNode[] = []
  const hasQuery = query.length > 0
  const needle = caseSensitive ? query : query.toLowerCase()

  const matchesNode = (node: ArchiveTreeNode): boolean => {
    if (!hasQuery) return false
    const haystack = caseSensitive ? node.path : node.path.toLowerCase()
    return haystack.includes(needle)
  }

  const subtreeCache = new Map<ArchiveTreeNode, boolean>()
  const subtreeHasMatch = (node: ArchiveTreeNode): boolean => {
    const cached = subtreeCache.get(node)
    if (cached !== undefined) return cached
    let found = matchesNode(node)
    if (!found) {
      for (const child of node.children) {
        if (subtreeHasMatch(child)) {
          found = true
          break
        }
      }
    }
    subtreeCache.set(node, found)
    return found
  }

  const visit = (list: readonly ArchiveTreeNode[], depth: number) => {
    const visibleSiblings = hasQuery
      ? list.filter((node) => matchesNode(node) || subtreeHasMatch(node))
      : list
    const setSize = visibleSiblings.length
    for (let i = 0; i < setSize; i += 1) {
      const node = visibleSiblings[i]
      if (!node) continue
      const matched = matchesNode(node)
      result.push({ node, depth, matched, posInSet: i + 1, setSize })
      if (node.kind === 'folder' && (hasQuery || expandedFolders.has(node.path))) {
        visit(node.children, depth + 1)
      }
    }
  }

  visit(nodes, 0)
  return result
}

function sanitizeDownloadFilename(rawName: string): string {
  let cleaned = ''
  for (let i = 0; i < rawName.length; i += 1) {
    const code = rawName.charCodeAt(i)
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x2f ||
      code === 0x5c
    ) {
      continue
    }
    cleaned += rawName[i] ?? ''
  }
  const trimmed = cleaned.trim()
  return trimmed.length > 0 && trimmed !== '.' && trimmed !== '..' ? trimmed : 'download'
}
