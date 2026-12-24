// Built-in sandboxed HtmlViewer with strict static/interactive bifurcation, CSP injection, link safety, and source toggle.
import { Code, Eye } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerStatus, useViewerToolbarActions } from '../context.js'
import {
  injectBeforeDocumentBodyClose,
  injectIntoDocumentHead,
  isSafeViewerUrl,
  normalizeViewerUrl,
  rewriteStaticHtmlLinks,
  stripUnsafeDocumentTags
} from '../sanitize.js'
import { isAbortError, readSourceAsText } from '../source.js'
import type { ViewerRenderContext, ViewerToolbarAction } from '../types.js'

export interface HtmlViewerPluginOptions {
  /** Opt-in interactive script execution inside sandbox="allow-scripts" (never combines with allow-same-origin). Defaults to false. */
  readonly allowScripts?: boolean
  readonly onNavigate?: (url: string) => void
}

export interface HtmlViewerProps {
  readonly context: ViewerRenderContext
  readonly options?: HtmlViewerPluginOptions
}

const STATIC_CSP =
  "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none';"
const INTERACTIVE_CSP =
  "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none';"
const LINK_MESSAGE_TYPE = 'kumi:html-viewer:navigate'

const LINK_BRIDGE_SCRIPT = `<script>(function(){document.addEventListener('click',function(e){var t=e.target;while(t&&t.nodeType===1){var tag=(t.localName||t.tagName||'').toLowerCase();if(tag==='a'||tag==='area'){var h=t.getAttribute('href')||t.getAttribute('xlink:href');if(h&&h.trim().charAt(0)!=='#'){e.preventDefault();window.parent.postMessage({type:'${LINK_MESSAGE_TYPE}',href:h},'*');}return;}t=t.parentElement;}},true);})();</script>`

export function HtmlViewer({ context, options }: HtmlViewerProps): ReactNode {
  const { resource, resolvedSource, onOpenResource, labels, unstyled } = context
  const allowScripts = options?.allowScripts ?? false
  const onNavigate = options?.onNavigate

  const [viewMode, setViewMode] = useState<'rendered' | 'source'>('rendered')
  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly html: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, html: resolvedSource.text } : null
  )

  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  useEffect(() => {
    if (resolvedSource.kind === 'text') {
      setLoaded({ source: resolvedSource, html: resolvedSource.text })
      return
    }
    const controller = new AbortController()
    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (html) => {
        if (!controller.signal.aborted) {
          setLoaded({ source: resolvedSource, html })
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return
        const error = err instanceof Error ? err : new Error(String(err))
        setLoaded({ source: resolvedSource, html: '', error })
      }
    )
    return () => {
      controller.abort()
    }
  }, [resolvedSource])

  const isCurrent = loaded !== null && loaded.source === resolvedSource
  const loadError = isCurrent ? loaded.error : undefined
  const rawHtml = isCurrent ? loaded.html : ''

  useViewerStatus(loadError ? 'error' : isCurrent ? 'ready' : 'loading', loadError)

  useEffect(() => {
    if (!allowScripts || viewMode !== 'rendered') {
      return
    }
    const handleMessage = (event: MessageEvent<unknown>) => {
      const iframeWindow = iframeRef.current?.contentWindow
      // sandbox="allow-scripts" without allow-same-origin always sends from opaque 'null' origin.
      if (!iframeWindow || event.source !== iframeWindow || event.origin !== 'null') {
        return
      }
      if (!isLinkBridgeMessage(event.data)) {
        return
      }
      const href = normalizeViewerUrl(event.data.href)
      if (!isSafeViewerUrl(href) || /^data:/i.test(href)) {
        return
      }
      if (onNavigate) {
        onNavigate(href)
      } else {
        onOpenResource?.({
          name: href,
          source: { kind: 'url', url: href }
        })
      }
    }
    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [allowScripts, onNavigate, onOpenResource, viewMode])

  const showRenderedHtmlLabel = labels.showRenderedHtml ?? 'Show rendered HTML'
  const showHtmlSourceLabel = labels.showHtmlSource ?? 'Show HTML source'

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'html-toggle-source',
        label: viewMode === 'source' ? showRenderedHtmlLabel : showHtmlSourceLabel,
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: () => {
          setViewMode((prev) => (prev === 'rendered' ? 'source' : 'rendered'))
        }
      }
    ],
    [showHtmlSourceLabel, showRenderedHtmlLabel, viewMode]
  )

  useViewerToolbarActions(toolbarActions)

  const srcDoc = useMemo(() => {
    if (!isCurrent || loadError) {
      return ''
    }
    return buildSandboxedSrcDoc(rawHtml, allowScripts)
  }, [allowScripts, isCurrent, loadError, rawHtml])

  if (!isCurrent || loadError) {
    return null
  }

  if (viewMode === 'source') {
    return (
      <div data-slot="html-source" className={cx(!unstyled && 'kumi-html-source') || undefined}>
        <pre className={cx(!unstyled && 'kumi-html-source-pre') || undefined}>
          <code>{rawHtml}</code>
        </pre>
      </div>
    )
  }

  return (
    <div data-slot="html-viewer" className={cx(!unstyled && 'kumi-html-viewer') || undefined}>
      <iframe
        ref={iframeRef}
        title={resource.name}
        sandbox={allowScripts ? 'allow-scripts' : ''}
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        className={cx(!unstyled && 'kumi-html-iframe') || undefined}
      />
    </div>
  )
}

function buildSandboxedSrcDoc(rawHtml: string, allowScripts: boolean): string {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${
    allowScripts ? INTERACTIVE_CSP : STATIC_CSP
  }">`
  const prepared = allowScripts
    ? stripUnsafeDocumentTags(rawHtml, { scriptingEnabled: true })
    : rewriteStaticHtmlLinks(rawHtml)
  const withCsp = injectIntoDocumentHead(prepared, cspMeta, { scriptingEnabled: allowScripts })
  if (!allowScripts) {
    return withCsp
  }
  return injectBeforeDocumentBodyClose(withCsp, LINK_BRIDGE_SCRIPT, { scriptingEnabled: true })
}

function isLinkBridgeMessage(
  value: unknown
): value is { readonly type: typeof LINK_MESSAGE_TYPE; readonly href: string } {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown> // Why: Narrowing untrusted MessageEvent.data after verifying non-null object.
  return record.type === LINK_MESSAGE_TYPE && typeof record.href === 'string'
}
