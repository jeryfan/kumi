// FileViewer plugin factory for JSON documents (.json, application/json, *+json excluding .ipynb; zero optional peers).
import {
  ArrowDownAZ,
  Braces,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Copy
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import {
  isAbortError,
  matchesResource,
  normalizeMimeType,
  readSourceAsText,
  useViewerFindMatch,
  useViewerStatus,
  useViewerToolbarActions,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerToolbarAction
} from '../viewer/index.js'
import { JsonViewer } from './JsonViewer.js'
import { collectDefaultExpandedPaths, parseJsonTextSafe, serializeJsonSafely } from './jsonUtils.js'
import { DEFAULT_JSON_VIEWER_LABELS, type JsonViewerLabels, type JsonViewMode } from './types.js'

const JSON_EXTENSIONS = ['json'] as const
const JSON_MIMES = ['application/json', 'text/json'] as const
const NOTEBOOK_MIME = 'application/x-ipynb+json'

export interface JsonViewerPluginOptions {
  readonly priority?: number
  readonly maxBytes?: number
  readonly defaultExpandDepth?: number
  readonly defaultViewMode?: JsonViewMode
  readonly defaultSortKeys?: boolean
  readonly maxNodes?: number
  readonly labels?: Partial<JsonViewerLabels>
}

/**
 * Creates a zero-optional-peer FileViewer plugin for `.json` and `+json` resources.
 * Integrates Tree/Raw mode, Expand/Collapse, Sort keys, Copy JSON, and Find directly into FileViewer's single toolbar.
 */
export function jsonViewerPlugin(options: JsonViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:json',
    priority: options.priority ?? 15,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      find: true,
      sourceToggle: true
    },
    canHandle: (resource) => {
      const mime = normalizeMimeType(resource.mimeType)
      if (mime === NOTEBOOK_MIME) return false
      if (
        matchesResource(resource, {
          extensions: JSON_EXTENSIONS,
          mimeTypes: JSON_MIMES
        })
      ) {
        return true
      }
      return Boolean(mime && mime.endsWith('+json'))
    },
    render: (ctx) => <JsonFileDocument context={ctx} options={options} />
  }
}

function JsonFileDocument({
  context,
  options
}: {
  readonly context: ViewerRenderContext
  readonly options: JsonViewerPluginOptions
}): ReactNode {
  const { resource, resolvedSource, findQuery, findCaseSensitive, unstyled } = context
  const defaultExpandDepth = options.defaultExpandDepth ?? 3
  const maxNodes = options.maxNodes ?? 8000
  const labels = useMemo<JsonViewerLabels>(
    () => ({
      ...DEFAULT_JSON_VIEWER_LABELS,
      ...options.labels
    }),
    [options.labels]
  )

  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly text: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, text: resolvedSource.text } : null
  )

  const [viewMode, setViewMode] = useState<JsonViewMode>(options.defaultViewMode ?? 'tree')
  const [sortKeys, setSortKeys] = useState<boolean>(options.defaultSortKeys ?? false)
  const [expandedPaths, setExpandedPaths] = useState<readonly string[] | undefined>(undefined)
  const [matchIndex, setMatchIndex] = useState(0)
  const [totalMatches, setTotalMatches] = useState(0)
  const [copied, setCopied] = useState(false)
  const mountedRef = useRef(true)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  useEffect(() => {
    setExpandedPaths(undefined)
    setMatchIndex(0)
    if (resolvedSource.kind === 'text') {
      setLoaded((prev) =>
        prev && prev.source === resolvedSource && prev.text === resolvedSource.text && !prev.error
          ? prev
          : { source: resolvedSource, text: resolvedSource.text }
      )
      return
    }
    const controller = new AbortController()
    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (text) => {
        if (!controller.signal.aborted) {
          setLoaded({ source: resolvedSource, text })
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return
        setLoaded({
          source: resolvedSource,
          text: '',
          error: err instanceof Error ? err : new Error(String(err))
        })
      }
    )
    return () => controller.abort()
  }, [resolvedSource])

  const currentLoaded = loaded && loaded.source === resolvedSource ? loaded : null
  const isReady = currentLoaded !== null && !currentLoaded.error
  const currentText = isReady ? currentLoaded.text : null
  const parsed = useMemo(
    () => (currentText !== null ? parseJsonTextSafe(currentText) : null),
    [currentText]
  )
  const isValidJson = Boolean(parsed?.ok)

  useViewerStatus(
    currentLoaded?.error ? 'error' : isReady ? 'ready' : 'loading',
    currentLoaded?.error
  )

  const handleCopyAll = useCallback(() => {
    if (!parsed?.ok) return
    const text = serializeJsonSafely(parsed.value, sortKeys, 2)
    void copyTextToClipboard(text).then((ok) => {
      if (!mountedRef.current || !ok) return
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopied(false)
      }, 1500)
    })
  }, [parsed, sortKeys])

  const handleExpandAll = useCallback(() => {
    if (!parsed?.ok) return
    setExpandedPaths(
      collectDefaultExpandedPaths(parsed.value, Number.POSITIVE_INFINITY, sortKeys, maxNodes)
    )
  }, [maxNodes, parsed, sortKeys])

  const handleCollapseAll = useCallback(() => {
    setExpandedPaths([])
  }, [])

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(() => {
    if (!isReady || !isValidJson) return []
    const rawActionLabel =
      options.labels?.rawViewAction ?? options.labels?.rawView ?? labels.rawViewAction
    const treeActionLabel =
      options.labels?.treeViewAction ?? options.labels?.treeView ?? labels.treeViewAction
    const actions: ViewerToolbarAction[] = [
      {
        id: 'json-mode',
        label: viewMode === 'tree' ? rawActionLabel : treeActionLabel,
        icon: viewMode === 'tree' ? <Code2 size={14} /> : <Braces size={14} />,
        active: viewMode === 'raw',
        onSelect: () => setViewMode((m) => (m === 'tree' ? 'raw' : 'tree'))
      }
    ]
    if (viewMode === 'tree') {
      actions.push(
        {
          id: 'json-expand',
          label: labels.expandAll,
          icon: <ChevronsUpDown size={14} />,
          onSelect: handleExpandAll
        },
        {
          id: 'json-collapse',
          label: labels.collapseAll,
          icon: <ChevronsDownUp size={14} />,
          onSelect: handleCollapseAll
        }
      )
    }
    actions.push(
      {
        id: 'json-sort',
        label: labels.sortKeys,
        icon: <ArrowDownAZ size={14} />,
        active: sortKeys,
        onSelect: () => setSortKeys((s) => !s)
      },
      {
        id: 'json-copy',
        label: copied ? labels.copiedJson : labels.copyJson,
        icon: copied ? <Check size={14} /> : <Copy size={14} />,
        onSelect: handleCopyAll
      }
    )
    return actions
  }, [
    copied,
    handleCollapseAll,
    handleCopyAll,
    handleExpandAll,
    isReady,
    isValidJson,
    labels,
    options.labels,
    sortKeys,
    viewMode
  ])

  useViewerToolbarActions(toolbarActions)

  const handleNextMatch = useCallback(() => {
    if (totalMatches === 0) return
    setMatchIndex((idx) => (idx + 1) % totalMatches)
  }, [totalMatches])

  const handlePrevMatch = useCallback(() => {
    if (totalMatches === 0) return
    setMatchIndex((idx) => (idx - 1 + totalMatches) % totalMatches)
  }, [totalMatches])

  const findReport = useMemo(
    () =>
      findQuery.trim().length > 0
        ? {
            currentIndex: totalMatches > 0 ? (matchIndex % totalMatches) + 1 : 0,
            totalMatches,
            onNext: handleNextMatch,
            onPrevious: handlePrevMatch
          }
        : null,
    [findQuery, handleNextMatch, handlePrevMatch, matchIndex, totalMatches]
  )

  useViewerFindMatch(findReport)

  if (!isReady || !currentLoaded) return null

  return (
    <JsonViewer
      toolbar={false}
      value={parsed?.ok ? parsed.value : undefined}
      rawText={parsed && !parsed.ok ? currentLoaded.text : undefined}
      rootName={resource.name}
      defaultExpandDepth={defaultExpandDepth}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      sortKeys={sortKeys}
      onSortKeysChange={setSortKeys}
      expandedPaths={expandedPaths}
      onExpandedPathsChange={setExpandedPaths}
      searchQuery={findQuery}
      caseSensitive={findCaseSensitive}
      activeMatchIndex={matchIndex}
      onActiveMatchIndexChange={setMatchIndex}
      onMatchCountChange={setTotalMatches}
      maxNodes={maxNodes}
      labels={options.labels}
      unstyled={unstyled}
      aria-label={resource.name}
      className={unstyled ? undefined : 'kumi-json-embedded'}
    />
  )
}
