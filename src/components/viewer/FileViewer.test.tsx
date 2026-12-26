// Unit tests for FileViewer shell, registry, source limits, two-stage loading, built-in viewers, LightboxOverlay, and ThumbnailRail.
import { runInNewContext } from 'node:vm'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, StrictMode, useEffect, useState, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  builtinViewerPlugins,
  copyToArrayBuffer,
  createViewerRegistry,
  DEFAULT_FILE_VIEWER_LABELS,
  FileViewer,
  LightboxOverlay,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerFindBar,
  ViewerOutlineRail,
  ViewerRailPortal,
  ViewerStateView,
  ViewerThumbnailRail,
  ViewerToolbar,
  ZoomableStage,
  type ViewerPlugin,
  type ViewerResolvedSource,
  type ViewerResource,
  type ViewerStatus,
  type ViewerToolbarAction
} from './index.js'

const ACTIVE_TOOLBAR_ACTIONS: readonly ViewerToolbarAction[] = [
  {
    id: 'grid-toggle',
    label: 'Show Grid',
    active: true,
    onSelect: () => undefined
  }
]

function ActiveActionBody(): ReactNode {
  useViewerToolbarActions(ACTIVE_TOOLBAR_ACTIONS)
  return <div>Body</div>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('createViewerRegistry', () => {
  it('resolves plugins by priority descending and lets later registrations win equal-priority ties', () => {
    const low: ViewerPlugin = {
      id: 'low',
      priority: 1,
      canHandle: () => true,
      render: () => <span>low</span>
    }
    const midA: ViewerPlugin = {
      id: 'mid-a',
      priority: 10,
      canHandle: () => true,
      render: () => <span>mid-a</span>
    }
    const midB: ViewerPlugin = {
      id: 'mid-b',
      priority: 10,
      canHandle: () => true,
      render: () => <span>mid-b</span>
    }
    const high: ViewerPlugin = {
      id: 'high',
      priority: 50,
      canHandle: (res) => res.name.endsWith('.special'),
      render: () => <span>high</span>
    }

    const registry = createViewerRegistry().use([low, midA]).use(midB).use(high)

    const regularRes: ViewerResource = {
      name: 'note.txt',
      source: { kind: 'text', text: 'hello' }
    }
    expect(registry.resolve(regularRes)?.id).toBe('mid-b')

    const specialRes: ViewerResource = {
      name: 'data.special',
      source: { kind: 'text', text: 'hello' }
    }
    expect(registry.resolve(specialRes)?.id).toBe('high')
  })
})

describe('FileViewer loading, race cancellation, and maxBytes enforcement', () => {
  it('aborts prior loader AbortSignal on rapid resource switching and ignores stale resolution', async () => {
    const signals: AbortSignal[] = []
    let resolveFirst: ((src: ViewerResolvedSource) => void) | undefined

    const resA: ViewerResource = {
      id: 'a',
      name: 'first.txt',
      source: {
        kind: 'loader',
        load: (signal) => {
          signals.push(signal)
          return new Promise<ViewerResolvedSource>((resolve) => {
            resolveFirst = resolve
          })
        }
      }
    }

    const resB: ViewerResource = {
      id: 'b',
      name: 'second.txt',
      source: {
        kind: 'loader',
        load: async (signal) => {
          signals.push(signal)
          return { kind: 'text', text: 'Second Content' }
        }
      }
    }

    const { rerender } = render(
      <FileViewer
        resource={resA}
        renderLoading={(res) => <div data-testid="custom-loading">Loading {res.name}</div>}
      />
    )

    expect(screen.getByTestId('custom-loading').textContent).toBe('Loading first.txt')
    expect(signals[0]?.aborted).toBe(false)

    rerender(
      <FileViewer
        resource={resB}
        renderLoading={(res) => <div data-testid="custom-loading">Loading {res.name}</div>}
      />
    )

    expect(signals[0]?.aborted).toBe(true)

    // Even if the stale first promise resolves late, second content stays displayed.
    resolveFirst?.({ kind: 'text', text: 'Stale First Content' })

    expect(await screen.findByText('Second Content')).toBeTruthy()
    expect(screen.queryByText('Stale First Content')).toBeNull()
  })

  it('enforces maxBytes pre-flight via resource.size without invoking loader', () => {
    const loadSpy = vi.fn()
    const onDownload = vi.fn()
    const resource: ViewerResource = {
      name: 'huge.txt',
      size: 2048,
      source: { kind: 'loader', load: loadSpy }
    }

    render(<FileViewer resource={resource} maxBytes={512} onDownload={onDownload} />)

    expect(loadSpy).not.toHaveBeenCalled()
    expect(screen.getByText('File is too large to preview')).toBeTruthy()
    const downloadButtons = screen.getAllByRole('button', { name: 'Download' })
    const stateDownloadBtn = downloadButtons.find((btn) => btn.closest('[data-slot="state"]'))
    expect(stateDownloadBtn).toBeDefined()
    if (stateDownloadBtn) {
      fireEvent.click(stateDownloadBtn)
    }
    expect(onDownload).toHaveBeenCalledWith(resource)
  })

  it('enforces maxBytes on actual UTF-8 byte length even when resource.size is omitted', () => {
    const resource: ViewerResource = {
      name: 'utf8.txt',
      source: { kind: 'text', text: '😀😀😀😀' } // 16 UTF-8 bytes
    }

    render(<FileViewer resource={resource} maxBytes={10} />)
    expect(screen.getByText('File is too large to preview')).toBeTruthy()
  })

  it('streams kind: url via response.body.getReader() and aborts immediately when actual bytes exceed maxBytes', async () => {
    let fetchSignal: AbortSignal | undefined
    const cancelSpy = vi.fn().mockResolvedValue(undefined)
    let readCall = 0

    const fakeResponse = {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'text/plain' }), // Missing Content-Length (or spoofed)
      body: {
        getReader: () => ({
          read: vi.fn(async () => {
            readCall += 1
            if (readCall === 1) {
              return { done: false, value: new Uint8Array(60) }
            }
            if (readCall === 2) {
              return { done: false, value: new Uint8Array(60) } // 120 > 100
            }
            return { done: true, value: undefined }
          }),
          cancel: cancelSpy,
          releaseLock: vi.fn()
        })
      }
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        fetchSignal = init?.signal ?? undefined
        return fakeResponse
      })
    )

    const resource: ViewerResource = {
      name: 'streamed.txt',
      source: { kind: 'url', url: 'https://example.test/streamed.txt' }
    }

    render(<FileViewer resource={resource} maxBytes={100} />)

    expect(await screen.findByText('File is too large to preview')).toBeTruthy()
    expect(fetchSignal?.aborted).toBe(true)
    expect(cancelSpy).toHaveBeenCalledTimes(1)
  })

  it('copies ArrayBuffer safely without neutering caller memory', () => {
    const original = new Uint8Array([1, 2, 3, 4])
    const copy = copyToArrayBuffer(original)
    expect(new Uint8Array(copy)).toEqual(new Uint8Array([1, 2, 3, 4]))
    original[0] = 99
    expect(new Uint8Array(copy)[0]).toBe(1)
  })
})

describe('Two-Stage Loading and retry()', () => {
  it('prevents 1-frame ready flash with initialStatus: loading, keeps plugin mounted inside inert wrapper, and supports retry()', async () => {
    const statuses: ViewerStatus[] = []
    let mountCount = 0
    let finishLoading: (() => void) | undefined
    let failLoading: ((err: Error) => void) | undefined

    function AsyncPluginBody(): ReactNode {
      const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
      const [err, setErr] = useState<Error | undefined>(undefined)

      useEffect(() => {
        mountCount += 1
        finishLoading = () => {
          setPhase('ready')
        }
        failLoading = (nextErr: Error) => {
          setErr(nextErr)
          setPhase('error')
        }
      }, [])

      useViewerStatus(phase, err)

      return <div data-testid="async-plugin-body">Mounted Plugin Content</div>
    }

    const asyncPlugin: ViewerPlugin = {
      id: 'test:async',
      priority: 100,
      initialStatus: 'loading',
      canHandle: () => true,
      render: () => <AsyncPluginBody />
    }

    const registry = createViewerRegistry().use(asyncPlugin)
    const resource: ViewerResource = {
      name: 'doc.pdf',
      source: { kind: 'text', text: 'payload' }
    }

    const { container } = render(
      <FileViewer
        resource={resource}
        registry={registry}
        onStatusChange={(status) => {
          statuses.push(status)
        }}
      />
    )

    // Stage 2 starts immediately in loading with zero 'ready' flash, plugin stays mounted inside inert wrapper.
    expect(mountCount).toBe(1)
    expect(statuses).toEqual(['loading'])
    const pluginWrapper = container.querySelector('[data-slot="plugin-content"]')
    expect(pluginWrapper?.hasAttribute('inert')).toBe(true)
    expect(container.querySelector('[data-slot="stage"]')?.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByTestId('async-plugin-body')).toBeTruthy()

    // Trigger Stage 2 error -> click Retry -> remounts plugin cleanly.
    failLoading?.(new Error('Worker failed'))
    expect(await screen.findByText('Worker failed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(mountCount).toBe(2)
    })

    // Resolve Stage 2 loading -> removes inert and transitions cleanly to ready.
    finishLoading?.()
    await waitFor(() => {
      expect(container.querySelector('[data-slot="plugin-content"]')?.hasAttribute('inert')).toBe(
        false
      )
    })
    expect(statuses[statuses.length - 1]).toBe('ready')
  })
})

describe('Built-in viewers (HtmlViewer, ImageViewer, TextViewer, MediaViewer)', () => {
  it('renders HtmlViewer in static sandbox="" by default with CSP and rewritten links (never allow-same-origin)', () => {
    const resource: ViewerResource = {
      name: 'preview.html',
      source: {
        kind: 'text',
        text: '<h1>Hello</h1><a href="#sec">Local</a><a href="https://evil.test">Out</a>'
      }
    }

    const { container } = render(<FileViewer resource={resource} />)
    const iframe = container.querySelector('iframe')
    expect(iframe).not.toBeNull()
    expect(iframe?.getAttribute('sandbox')).toBe('')
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer')

    const srcDoc = iframe?.getAttribute('srcdoc') ?? ''
    expect(srcDoc).toContain('Content-Security-Policy')
    expect(srcDoc).toContain("default-src 'none'")
    expect(srcDoc).toContain('href="#sec"')
    expect(srcDoc).not.toMatch(/\shref="https:\/\/evil\.test"/)
    expect(srcDoc).toContain('data-kumi-blocked-href="https://evil.test"')

    // Toggle to HTML source mode via toolbar action
    fireEvent.click(screen.getByRole('button', { name: 'Show HTML source' }))
    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.getByText(/<h1>Hello<\/h1>/)).toBeTruthy()
  })

  it('validates postMessage event.source and URL safety when HtmlViewer allowScripts is true (never allow-same-origin)', () => {
    const onNavigate = vi.fn()
    const registry = createViewerRegistry().use(
      builtinViewerPlugins({ html: { allowScripts: true, onNavigate } })
    )
    const resource: ViewerResource = {
      name: 'interactive.html',
      source: { kind: 'text', text: '<a href="https://docs.example.com">Docs</a>' }
    }

    const { container } = render(<FileViewer resource={resource} registry={registry} />)
    const iframe = container.querySelector('iframe')
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin')

    // Message from wrong source is rejected.
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'kumi:html-viewer:navigate', href: 'https://docs.example.com' },
        origin: 'null',
        source: window
      })
    )
    expect(onNavigate).not.toHaveBeenCalled()

    // Message from matching iframe contentWindow with non-opaque origin is rejected.
    const iframeWindow = iframe?.contentWindow
    expect(iframeWindow).not.toBeNull()
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'kumi:html-viewer:navigate', href: 'https://docs.example.com' },
        origin: 'https://spoofed.example',
        source: iframeWindow
      })
    )
    expect(onNavigate).not.toHaveBeenCalled()

    // Unsafe URLs and control-char / entity obfuscated data: URLs from matching iframe are rejected.
    for (const blockedHref of [
      'javascript:alert(1)',
      'data:image/png;base64,iVBORw0KGgo=',
      'da\x09ta:image/png;base64,iVBORw0KGgo=',
      '&#100;ata:image/png;base64,iVBORw0KGgo=',
      'data&colon;image/png;base64,iVBORw0KGgo='
    ]) {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'kumi:html-viewer:navigate', href: blockedHref },
          origin: 'null',
          source: iframeWindow
        })
      )
    }
    expect(onNavigate).not.toHaveBeenCalled()

    // Safe URL from matching iframe contentWindow with opaque 'null' origin is forwarded.
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'kumi:html-viewer:navigate', href: 'https://docs.example.com' },
        origin: 'null',
        source: iframeWindow
      })
    )
    expect(onNavigate).toHaveBeenCalledWith('https://docs.example.com')
  })

  it('injects CSP outside HTML comments and strips base/meta refresh in allowScripts mode', () => {
    const staticRender = render(
      <FileViewer
        resource={{
          name: 'comment-head.html',
          mimeType: 'text/html',
          source: { kind: 'text', text: '<!-- <head> --><p>hi</p>' }
        }}
      />
    )
    const staticSrcDoc =
      staticRender.container.querySelector('iframe')?.getAttribute('srcdoc') ?? ''
    expect(staticSrcDoc).toContain('<meta http-equiv="Content-Security-Policy"')
    expect(staticSrcDoc).not.toMatch(/<!--\s*<head><meta/i)
    staticRender.unmount()

    const interactiveRegistry = createViewerRegistry().use(
      builtinViewerPlugins({ html: { allowScripts: true } })
    )
    const interactiveRender = render(
      <FileViewer
        registry={interactiveRegistry}
        resource={{
          name: 'interactive-meta.html',
          mimeType: 'text/html',
          source: {
            kind: 'text',
            text: '<html><head><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"></head><body><!-- </body> --><p>ok</p></body></html>'
          }
        }}
      />
    )
    const interactiveSrcDoc =
      interactiveRender.container.querySelector('iframe')?.getAttribute('srcdoc') ?? ''
    expect(interactiveSrcDoc).not.toContain('<base ')
    expect(interactiveSrcDoc).not.toContain('http-equiv="refresh"')
    expect(interactiveSrcDoc).toContain('<meta http-equiv="Content-Security-Policy"')
    expect(interactiveSrcDoc).not.toMatch(/<!--\s*<script/i)
  })

  it('isolates SVG images inside <img> with sanitized managed ObjectURL and never revokes caller URLs', async () => {
    const createdBlobs: Blob[] = []
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      if (obj instanceof Blob) {
        createdBlobs.push(obj)
      }
      return 'blob:kumi-svg-1'
    })
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const svgBlobResource: ViewerResource = {
      name: 'vector.svg',
      mimeType: 'image/svg+xml',
      source: {
        kind: 'blob',
        blob: new Blob(
          [
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="5" cy="5" r="4"/></svg>'
          ],
          {
            type: 'image/svg+xml'
          }
        )
      }
    }

    const { container, unmount } = render(
      <StrictMode>
        <FileViewer resource={svgBlobResource} />
      </StrictMode>
    )

    await waitFor(() => {
      const img = container.querySelector('img[alt="vector.svg"]')
      expect(img).not.toBeNull()
      expect(img?.getAttribute('src')).toBe('blob:kumi-svg-1')
    })
    expect(container.querySelector('[data-slot="image-viewer"] svg')).toBeNull()
    expect(createSpy).toHaveBeenCalled()

    const lastBlob = createdBlobs[createdBlobs.length - 1]
    expect(lastBlob?.type).toBe('image/svg+xml')
    const blobText = lastBlob ? new TextDecoder().decode(await lastBlob.arrayBuffer()) : ''
    expect(blobText.toLowerCase()).not.toContain('<script')
    expect(blobText).not.toContain('alert(1)')
    expect(blobText).toContain('<circle')

    unmount()
    expect(revokeSpy).toHaveBeenCalledWith('blob:kumi-svg-1')

    createSpy.mockClear()
    revokeSpy.mockClear()

    // Caller-owned URL must never be revoked.
    const callerUrlRes: ViewerResource = {
      name: 'photo.png',
      source: { kind: 'url', url: 'blob:caller-owned-url' }
    }
    const rendered = render(<FileViewer resource={callerUrlRes} />)
    expect(rendered.container.querySelector('img')?.getAttribute('src')).toBe(
      'blob:caller-owned-url'
    )
    rendered.unmount()
    expect(createSpy).not.toHaveBeenCalled()
    expect(revokeSpy).not.toHaveBeenCalled()
  })

  it('enforces safe image MIME allowlist and sanitizes SVG text/bytes sources before URL.createObjectURL', async () => {
    const createdBlobs: Blob[] = []
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      if (obj instanceof Blob) {
        createdBlobs.push(obj)
      }
      return `blob:kumi-safe-${createdBlobs.length}`
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    // 1. Untrusted text/html MIME on a .png bytes/blob resource normalizes to image/png (never text/html).
    const htmlMimePng = render(
      <FileViewer
        resource={{
          name: 'spoofed.png',
          mimeType: 'text/html',
          source: {
            kind: 'blob',
            blob: new Blob(['<html><script>alert(1)</script></html>'], { type: 'text/html' })
          }
        }}
      />
    )
    expect(createdBlobs.length).toBeGreaterThan(0)
    expect(createdBlobs[createdBlobs.length - 1]?.type).toBe('image/png')
    htmlMimePng.unmount()

    // 2. Untrusted image/* MIME with unknown extension is rejected cleanly without calling createObjectURL.
    createSpy.mockClear()
    createdBlobs.length = 0
    const rejectedMime = render(
      <FileViewer
        resource={{
          name: 'payload.unknown',
          mimeType: 'image/evil+xml',
          source: { kind: 'text', text: '<script>alert(1)</script>' }
        }}
      />
    )
    expect(createSpy).not.toHaveBeenCalled()
    expect(rejectedMime.container.querySelector('img')).toBeNull()
    expect(await screen.findByText(/Unsupported or untrusted image MIME type/)).toBeTruthy()
    rejectedMime.unmount()

    // 3. SVG text and bytes sources strip <script>, <foreignObject>, onload, and javascript:/data:text/html hrefs.
    createSpy.mockClear()
    createdBlobs.length = 0
    const maliciousSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)"><script>alert(2)</script><foreignObject width="50" height="50"><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(3)"/></div></foreignObject><a href="javascript:alert(4)" xlink:href="data:text/html,&lt;script&gt;alert(5)&lt;/script&gt;"><rect width="10" height="10" onclick="alert(6)"/></a></svg>'

    const svgTextView = render(
      <FileViewer
        resource={{
          name: 'attack-text.svg',
          mimeType: 'image/svg+xml',
          source: { kind: 'text', text: maliciousSvg }
        }}
      />
    )
    expect(svgTextView.container.querySelector('img[alt="attack-text.svg"]')).not.toBeNull()
    const sanitizedTextBlob = createdBlobs[createdBlobs.length - 1]
    expect(sanitizedTextBlob?.type).toBe('image/svg+xml')
    const sanitizedText = sanitizedTextBlob
      ? new TextDecoder().decode(await sanitizedTextBlob.arrayBuffer())
      : ''
    expect(sanitizedText.toLowerCase()).not.toContain('<script')
    expect(sanitizedText.toLowerCase()).not.toContain('<foreignobject')
    expect(sanitizedText.toLowerCase()).not.toContain('onload')
    expect(sanitizedText.toLowerCase()).not.toContain('onclick')
    expect(sanitizedText.toLowerCase()).not.toContain('javascript:')
    expect(sanitizedText.toLowerCase()).not.toContain('data:text/html')
    expect(sanitizedText).toContain('<rect')
    svgTextView.unmount()

    createSpy.mockClear()
    createdBlobs.length = 0
    const svgBytesView = render(
      <FileViewer
        resource={{
          name: 'attack-bytes.svg',
          mimeType: 'image/svg+xml',
          source: { kind: 'bytes', bytes: new TextEncoder().encode(maliciousSvg) }
        }}
      />
    )
    expect(svgBytesView.container.querySelector('img[alt="attack-bytes.svg"]')).not.toBeNull()
    const sanitizedBytesBlob = createdBlobs[createdBlobs.length - 1]
    const sanitizedBytesText = sanitizedBytesBlob
      ? new TextDecoder().decode(await sanitizedBytesBlob.arrayBuffer())
      : ''
    expect(sanitizedBytesText.toLowerCase()).not.toContain('<script')
    expect(sanitizedBytesText.toLowerCase()).not.toContain('onload')
    expect(sanitizedBytesText.toLowerCase()).not.toContain('javascript:')
    svgBytesView.unmount()

    // 4. Malformed / DOCTYPE XXE SVG is rejected without ever calling URL.createObjectURL.
    createSpy.mockClear()
    const xxeSvg = render(
      <FileViewer
        resource={{
          name: 'xxe.svg',
          mimeType: 'image/svg+xml',
          source: {
            kind: 'text',
            text: '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>'
          }
        }}
      />
    )
    expect(createSpy).not.toHaveBeenCalled()
    expect(xxeSvg.container.querySelector('img')).toBeNull()
    xxeSvg.unmount()
  })

  it('supports TextViewer find bar matching, next/previous navigation, and truncation notice', () => {
    const resource: ViewerResource = {
      name: 'notes.txt',
      source: { kind: 'text', text: 'Alpha beta\nalpha gamma\nALPHA delta' }
    }

    render(<FileViewer resource={resource} />)
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))

    const input = screen.getByPlaceholderText('Find...')
    fireEvent.change(input, { target: { value: 'alpha' } })
    expect(screen.getByText('1 / 3')).toBeTruthy()

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('2 / 3')).toBeTruthy()

    // Enable case sensitivity -> only exact lowercase "alpha" matches
    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    expect(screen.getByText('1 / 1')).toBeTruthy()
  })

  it('renders MediaViewer for audio and video resources', () => {
    const { container } = render(
      <FileViewer
        resource={{
          name: 'clip.mp4',
          mimeType: 'video/mp4',
          source: { kind: 'url', url: 'https://example.test/clip.mp4' }
        }}
      />
    )
    const video = container.querySelector('video')
    expect(video).not.toBeNull()
    expect(video?.getAttribute('src')).toBe('https://example.test/clip.mp4')
  })
})

describe('Styling, slots, standalone rendering, LightboxOverlay, and ViewerThumbnailRail', () => {
  it('renders standalone without KumiProvider with data-kumi-scope, supports unstyled + 7 slots, and forwards ref', () => {
    const ref = createRef<HTMLDivElement>()
    const { container, rerender } = render(
      <FileViewer
        ref={ref}
        data-testid="fv-root"
        resource={{ name: 'a.txt', source: { kind: 'text', text: 'hello' } }}
        classNames={{
          root: 'custom-root',
          toolbar: 'custom-toolbar',
          findBar: 'custom-find',
          stage: 'custom-stage'
        }}
      />
    )

    const root = screen.getByTestId('fv-root')
    expect(ref.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.classList.contains('kumi-viewer')).toBe(true)
    expect(root.classList.contains('custom-root')).toBe(true)
    expect(
      container.querySelector('[data-slot="toolbar"]')?.classList.contains('custom-toolbar')
    ).toBe(true)
    expect(container.querySelector('[data-slot="stage"]')?.classList.contains('custom-stage')).toBe(
      true
    )

    // Unstyled mode strips data-kumi-scope and kumi-* classes while keeping custom slot classes.
    rerender(
      <FileViewer
        data-testid="fv-root"
        unstyled
        resource={null}
        classNames={{ root: 'only-root', empty: 'only-empty' }}
      />
    )
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)
    expect(root.classList.contains('kumi-viewer')).toBe(false)
    expect(root.classList.contains('only-root')).toBe(true)
    expect(container.querySelector('[data-slot="empty"]')?.classList.contains('only-empty')).toBe(
      true
    )
  })

  it('opens ImageViewer LightboxOverlay inside KumiProvider dark portal host and closes on Escape', async () => {
    const { container } = render(
      <KumiProvider data-theme="dark">
        <FileViewer
          resource={{
            name: 'diagram.png',
            source: { kind: 'url', url: 'https://example.test/diagram.png' }
          }}
        />
      </KumiProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const exitBtn = await screen.findByRole('button', { name: 'Exit fullscreen' })
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(portalHost?.contains(exitBtn)).toBe(true)
    expect(exitBtn.closest('[data-theme="dark"]')).not.toBeNull()

    fireEvent.keyDown(exitBtn, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Exit fullscreen' })).toBeNull()
    })
  })

  it('virtualizes large page lists in ViewerThumbnailRail and supports keyboard navigation', () => {
    const onSelectPage = vi.fn()
    const items = Array.from({ length: 200 }, (_, i) => ({
      id: `p-${i + 1}`,
      pageNumber: i + 1
    }))

    const { container } = render(
      <ViewerThumbnailRail items={items} activePage={1} onSelectPage={onSelectPage} />
    )

    const renderedButtons = container.querySelectorAll('button[data-page]')
    expect(renderedButtons.length).toBeGreaterThan(0)
    expect(renderedButtons.length).toBeLessThan(30)

    const nav = screen.getByRole('navigation', { name: 'Pages' })
    fireEvent.keyDown(nav, { key: 'ArrowDown' })
    expect(onSelectPage).toHaveBeenCalledWith(2)
  })

  it('hides the toolbar when toolbar={false}', () => {
    const { container } = render(
      <FileViewer
        toolbar={false}
        resource={{ name: 'a.txt', source: { kind: 'text', text: 'no toolbar' } }}
      />
    )
    expect(container.querySelector('[data-slot="toolbar"]')).toBeNull()
    expect(screen.getByText('no toolbar')).toBeTruthy()
  })

  it('recovers cleanly from Stage 1 loader errors via retry()', async () => {
    let attempts = 0
    const resource: ViewerResource = {
      name: 'flaky.txt',
      source: {
        kind: 'loader',
        load: async () => {
          attempts += 1
          if (attempts === 1) {
            throw new Error('Network offline')
          }
          return { kind: 'text', text: 'Recovered Text' }
        }
      }
    }

    render(<FileViewer resource={resource} />)
    expect(await screen.findByText('Network offline')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Recovered Text')).toBeTruthy()
    expect(attempts).toBe(2)
  })

  it('renders built-in unsupported fallback and supports custom renderUnsupported', () => {
    const unknownResource: ViewerResource = {
      name: 'archive.unknownbin',
      mimeType: 'application/octet-stream',
      source: { kind: 'bytes', bytes: new Uint8Array([1, 2, 3]) }
    }

    const { rerender } = render(<FileViewer resource={unknownResource} />)
    expect(screen.getByText('Preview unavailable')).toBeTruthy()

    rerender(
      <FileViewer
        resource={unknownResource}
        renderUnsupported={(res) => <div data-testid="custom-unsupported">{res.name}</div>}
      />
    )
    expect(screen.getByTestId('custom-unsupported').textContent).toBe('archive.unknownbin')
  })

  it('prevents default browser zoom on Ctrl+wheel via native non-passive listener in ZoomableStage', () => {
    const { container } = render(
      <FileViewer
        resource={{
          name: 'photo.png',
          mimeType: 'image/png',
          source: { kind: 'url', url: 'https://example.com/photo.png' }
        }}
      />
    )
    const viewport = container.querySelector('[data-slot="zoom-viewport"]') as HTMLElement
    expect(viewport).not.toBeNull()

    const wheelEvent = new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: -100,
      bubbles: true,
      cancelable: true
    })
    fireEvent(viewport, wheelEvent)
    expect(wheelEvent.defaultPrevented).toBe(true)
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).not.toBe('100%')
  })

  it('places CSP <meta> in top-level <head> ahead of <iframe>/<svg> and blocks data: link bridge messages', () => {
    const onNavigate = vi.fn()
    const htmlWithFakeHeads =
      '<!doctype html><html><iframe><head></head></iframe><svg><head></head></svg><body><p>hi</p></body></html>'
    const registry = createViewerRegistry().use(
      builtinViewerPlugins({
        html: { allowScripts: true, onNavigate }
      })
    )
    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'tricky.html',
          mimeType: 'text/html',
          source: { kind: 'text', text: htmlWithFakeHeads }
        }}
      />
    )

    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    expect(iframe).not.toBeNull()
    const srcDoc = iframe.getAttribute('srcdoc') ?? ''
    const cspIdx = srcDoc.indexOf('http-equiv="Content-Security-Policy"')
    expect(cspIdx).toBeGreaterThan(-1)
    expect(cspIdx).toBeLessThan(srcDoc.indexOf('<iframe'))
    expect(cspIdx).toBeLessThan(srcDoc.indexOf('<svg'))

    // Simulate a data: navigation message posted from inside the iframe; must be ignored.
    const fakeSource = iframe.contentWindow
    if (fakeSource) {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: fakeSource,
          origin: 'null',
          data: {
            type: 'kumi:html-viewer:navigate',
            href: 'data:image/png;base64,iVBORw0KGgo='
          }
        })
      )
      expect(onNavigate).not.toHaveBeenCalled()
    }
  })

  it('retains data-active on active plugin actions moved into compact ViewerToolbar overflow menu', async () => {
    const originalRO = globalThis.ResizeObserver
    const callbacks: ResizeObserverCallback[] = []
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb)
      }
      observe(target: Element) {
        const entry = {
          target,
          contentRect: {
            width: 320,
            height: 40,
            top: 0,
            left: 0,
            bottom: 40,
            right: 320,
            x: 0,
            y: 0,
            toJSON: () => ({})
          }
        } as unknown as ResizeObserverEntry // Why: minimal ResizeObserverEntry stub to trigger compact toolbar breakpoint in jsdom.
        for (const cb of callbacks) {
          cb([entry], this as unknown as ResizeObserver) // Why: minimal ResizeObserver mock instance.
        }
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    try {
      const registry = createViewerRegistry().use({
        id: 'test-active-action',
        canHandle: () => true,
        render: () => <ActiveActionBody />
      })

      render(
        <FileViewer
          registry={registry}
          resource={{ name: 'doc.custom', source: { kind: 'text', text: 'x' } }}
        />
      )

      const moreBtn = await screen.findByRole('button', { name: 'More actions' })
      fireEvent.click(moreBtn)

      const overflowItem = await screen.findByRole('menuitem', { name: 'Show Grid' })
      expect(overflowItem.hasAttribute('data-active')).toBe(true)
    } finally {
      vi.stubGlobal('ResizeObserver', originalRO)
    }
  })

  it('mounts ViewerFindBar inside [data-slot="stage"] as a floating overlay without shifting outer body layout', () => {
    const { container } = render(
      <FileViewer
        resource={{ name: 'doc.txt', source: { kind: 'text', text: 'alpha beta alpha' } }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const stage = container.querySelector('[data-slot="stage"]')
    const findBar = container.querySelector('[data-slot="findBar"]')
    expect(stage).not.toBeNull()
    expect(findBar).not.toBeNull()
    expect(stage?.contains(findBar)).toBe(true)
  })

  it('reveals floating left-edge rail on hover intent, dismisses on Escape, and toggles docked mode via Dock button', () => {
    vi.useFakeTimers()
    try {
      const registry = createViewerRegistry().use({
        id: 'test-rail-plugin',
        capabilities: { thumbnails: true },
        canHandle: () => true,
        render: () => <TestHoverRailBody />
      })

      const { container } = render(
        <FileViewer
          registry={registry}
          resource={{ name: 'deck.mock', source: { kind: 'text', text: 'slide' } }}
        />
      )

      const trigger = screen.getByRole('button', { name: 'Show navigation sidebar: Slides' })
      const railAside = container.querySelector('[data-slot="rail"]')
      expect(railAside?.getAttribute('data-rail-mode')).toBe('floating')
      expect(railAside?.hasAttribute('data-open')).toBe(false)
      expect(trigger.querySelectorAll('.kumi-viewer-rail-tick')).toHaveLength(4)

      // Pointer down cancels pending hover-intent so nearby resize drags never open the rail.
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' })
      fireEvent.pointerDown(window)
      act(() => {
        vi.advanceTimersByTime(200)
      })
      expect(railAside?.hasAttribute('data-open')).toBe(false)

      // Hover for >= 120ms slides open the floating glassmorphic drawer.
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' })
      act(() => {
        vi.advanceTimersByTime(150)
      })
      expect(railAside?.hasAttribute('data-open')).toBe(true)
      expect(screen.getByText('Hover Rail Content')).toBeTruthy()

      // Escape dismisses floating rail and restores focus to edge trigger.
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(railAside?.hasAttribute('data-open')).toBe(false)
      expect(document.activeElement).toBe(trigger)

      // Click opens drawer; clicking Dock pins it side-by-side and removes edge trigger.
      fireEvent.click(trigger)
      expect(railAside?.hasAttribute('data-open')).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Dock sidebar' }))
      expect(railAside?.getAttribute('data-rail-mode')).toBe('docked')
      expect(container.querySelector('[data-slot="rail-trigger"]')).toBeNull()

      // Undock collapses it cleanly back to the left-edge tick strip.
      fireEvent.click(screen.getByRole('button', { name: 'Undock sidebar' }))
      expect(railAside?.getAttribute('data-rail-mode')).toBe('floating')
      expect(container.querySelector('[data-slot="rail-trigger"]')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders format-aware loading skeletons (document, slide, sheet) during Stage 1 loading and strips classes when unstyled', () => {
    const { container, rerender } = render(
      <FileViewer
        resource={{
          id: 'sheet-load',
          name: 'budgets.xlsx',
          extension: 'xlsx',
          source: { kind: 'loader', load: pendingNeverSource }
        }}
        registry={createViewerRegistry().use({
          id: 'mock-sheet',
          canHandle: () => true,
          render: () => <div />
        })}
      />
    )

    const sheetState = container.querySelector('[data-slot="state"][data-state="loading"]')
    expect(sheetState?.getAttribute('data-loading-variant')).toBe('sheet')
    expect(sheetState?.querySelector('[data-slot="loading-skeleton"]')).not.toBeNull()

    rerender(
      <FileViewer
        resource={{
          id: 'slide-load',
          name: 'deck.pptx',
          extension: 'pptx',
          source: { kind: 'loader', load: pendingNeverSource }
        }}
        registry={createViewerRegistry().use({
          id: 'mock-slide',
          canHandle: () => true,
          render: () => <div />
        })}
      />
    )
    expect(
      container
        .querySelector('[data-slot="state"][data-state="loading"]')
        ?.getAttribute('data-loading-variant')
    ).toBe('slide')

    rerender(
      <FileViewer
        unstyled
        resource={{
          id: 'doc-load',
          name: 'spec.pdf',
          extension: 'pdf',
          source: { kind: 'loader', load: pendingNeverSource }
        }}
        registry={createViewerRegistry().use({
          id: 'mock-doc',
          canHandle: () => true,
          render: () => <div />
        })}
      />
    )
    const docState = container.querySelector('[data-slot="state"][data-state="loading"]')
    expect(docState?.getAttribute('data-loading-variant')).toBe('document')
    expect(container.querySelector('[class*="kumi-"]')).toBeNull()
  })

  it('hides duplicate title in toolbar="embedded" mode, auto-hides when a plugin has zero controls, and renders controls when present', () => {
    const emptyPlugin: ViewerPlugin = {
      id: 'test-minimal',
      canHandle: () => true,
      render: () => <div data-testid="minimal-body">Minimal Body</div>
    }
    const emptyRegistry = createViewerRegistry().use(emptyPlugin)

    const { container, rerender } = render(
      <FileViewer
        toolbar="embedded"
        registry={emptyRegistry}
        resource={{ name: 'plain.min', source: { kind: 'text', text: 'hello' } }}
      />
    )
    // Auto-hides completely when embedded toolbar has zero controls/actions/download/slots
    expect(container.querySelector('[data-slot="toolbar"]')).toBeNull()
    expect(screen.getByTestId('minimal-body')).toBeTruthy()

    // Renders compact embedded toolbar without duplicate filename when capabilities or download exist
    const onDownload = vi.fn()
    rerender(
      <FileViewer
        toolbar="embedded"
        onDownload={onDownload}
        resource={{ name: 'report.txt', source: { kind: 'text', text: 'alpha beta' } }}
      />
    )
    const toolbar = container.querySelector('[data-slot="toolbar"]')
    expect(toolbar).not.toBeNull()
    expect(toolbar?.getAttribute('data-variant')).toBe('embedded')
    expect(toolbar?.querySelector('[data-slot="title"]')).toBeNull()
    expect(toolbar?.querySelector('[data-slot="badge"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Find in document' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy()

    // Explicit default standalone toolbar still renders both title and file-type badge.
    rerender(
      <FileViewer
        onDownload={onDownload}
        resource={{ name: 'report.txt', source: { kind: 'text', text: 'alpha beta' } }}
      />
    )
    const defaultToolbar = container.querySelector('[data-slot="toolbar"]')
    expect(defaultToolbar?.querySelector('[data-slot="title"]')?.textContent).toBe('report.txt')
    expect(defaultToolbar?.querySelector('[data-slot="badge"]')?.textContent).toBe('TXT')

    // Explicit showBadge={true} on ViewerToolbar variant="embedded" keeps the toolbar visible and renders the badge.
    rerender(
      <ViewerToolbar
        variant="embedded"
        badge="TXT"
        showBadge
        zoom={1}
        labels={DEFAULT_FILE_VIEWER_LABELS}
      />
    )
    const explicitBadgeToolbar = container.querySelector('[data-slot="toolbar"]')
    expect(explicitBadgeToolbar?.querySelector('[data-slot="badge"]')?.textContent).toBe('TXT')
  })

  it('passes live ViewerToolbarProps to renderToolbar and updates zoom interactively', () => {
    const receivedVariants: string[] = []
    render(
      <FileViewer
        toolbar="embedded"
        resource={{
          name: 'diagram.png',
          source: { kind: 'url', url: 'https://example.test/diagram.png' }
        }}
        renderToolbar={(props) => {
          receivedVariants.push(props.variant ?? 'none')
          return (
            <div data-testid="custom-toolbar">
              <span data-testid="custom-zoom">{Math.round(props.zoom * 100)}%</span>
              <button type="button" onClick={props.onZoomIn}>
                Custom Zoom In
              </button>
            </div>
          )
        }}
      />
    )

    expect(receivedVariants[0]).toBe('embedded')
    expect(screen.getByTestId('custom-zoom').textContent).toBe('100%')
    fireEvent.click(screen.getByRole('button', { name: 'Custom Zoom In' }))
    expect(screen.getByTestId('custom-zoom').textContent).toBe('125%')
  })

  it('allows zooming in and out smoothly after clicking Fit page on ZoomableStage', async () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-svg-fit')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    try {
      const { container } = render(
        <FileViewer
          resource={{
            name: 'diagram.svg',
            mimeType: 'image/svg+xml',
            source: {
              kind: 'blob',
              blob: new Blob(
                ['<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'],
                {
                  type: 'image/svg+xml'
                }
              )
            }
          }}
        />
      )

      await waitFor(() => {
        expect(container.querySelector('[data-slot="zoom-viewport"]')).not.toBeNull()
        expect(container.querySelector('[data-slot="zoom-canvas"]')).not.toBeNull()
      })
      const viewport = container.querySelector('[data-slot="zoom-viewport"]')
      const content = container.querySelector('[data-slot="zoom-canvas"]')
      expect(viewport).not.toBeNull()
      expect(content).not.toBeNull()

      Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 432 })
      Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 432 })
      Object.defineProperty(content, 'offsetWidth', { configurable: true, value: 200 })
      Object.defineProperty(content, 'offsetHeight', { configurable: true, value: 100 })

      fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))
      expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('200%')

      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
      expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('225%')

      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
      expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('200%')

      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
      expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('175%')
    } finally {
      createSpy.mockRestore()
      revokeSpy.mockRestore()
    }
  })

  it('suppresses the left navigation rail trigger and panel when rail={false}', () => {
    const registry = createViewerRegistry().use({
      id: 'test-rail-toggle',
      canHandle: (r) => r.name.endsWith('.slides'),
      capabilities: { thumbnails: true },
      render: () => <TestHoverRailBody />
    })
    const resource: ViewerResource = {
      name: 'deck.slides',
      source: { kind: 'text', text: 'slides' }
    }

    const { container, rerender } = render(
      <FileViewer registry={registry} resource={resource} rail={false} />
    )
    expect(container.querySelector('[data-slot="rail-trigger"]')).toBeNull()
    expect(container.querySelector('[data-slot="rail"]')).toBeNull()
    expect(screen.getByText('Slide Stage')).toBeTruthy()

    rerender(<FileViewer registry={registry} resource={resource} rail />)
    expect(container.querySelector('[data-slot="rail-trigger"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="rail"]')).not.toBeNull()
  })

  it('preserves rotation, find query, fit mode, and mounted rail state when docking and undocking the sidebar (P1-1)', () => {
    const registry = createViewerRegistry().use({
      id: 'test-stateful-rail',
      capabilities: { thumbnails: true, rotate: true, find: true, zoom: true },
      canHandle: () => true,
      render: (ctx) => <TestStatefulRailBody findQuery={ctx.findQuery} />
    })
    const resource: ViewerResource = {
      name: 'deck.mock',
      source: { kind: 'text', text: 'slides' }
    }

    render(<FileViewer registry={registry} resource={resource} />)

    // Mutate rotation, fit mode, and find query.
    fireEvent.click(screen.getByRole('button', { name: 'Rotate clockwise' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'hello' } })

    expect(screen.getByTestId('stage-rotation').textContent).toBe('90')
    expect(screen.getByTestId('stage-fit').textContent).toBe('page')
    expect(screen.getByTestId('stage-query').textContent).toBe('hello')

    // Open floating rail, dock it, then undock it — none of the viewer state may be wiped.
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Slides' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dock sidebar' }))
    expect(screen.getByTestId('stage-rotation').textContent).toBe('90')
    expect(screen.getByTestId('stage-fit').textContent).toBe('page')
    expect(screen.getByTestId('stage-query').textContent).toBe('hello')
    expect(screen.getByText('Hover Rail Content')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Undock sidebar' }))
    expect(screen.getByTestId('stage-rotation').textContent).toBe('90')
    expect(screen.getByTestId('stage-fit').textContent).toBe('page')
    expect(screen.getByTestId('stage-query').textContent).toBe('hello')
    expect(screen.getByText('Hover Rail Content')).toBeTruthy()
  })

  it('does not abort or reload Stage 1 async loader when registry recreates a plugin with the same id (P1-2)', async () => {
    let loadCalls = 0
    let aborted = false
    let resolveLoad: ((src: ViewerResolvedSource) => void) | undefined

    const stableSource: ViewerResource['source'] = {
      kind: 'loader',
      load: (signal) => {
        loadCalls += 1
        signal.addEventListener('abort', () => {
          aborted = true
        })
        return new Promise<ViewerResolvedSource>((resolve) => {
          resolveLoad = resolve
        })
      }
    }

    const { rerender } = render(
      <FileViewer
        registry={buildStablePluginRegistry('v1')}
        resource={{ name: 'doc.custom', source: stableSource }}
      />
    )
    expect(loadCalls).toBe(1)
    expect(aborted).toBe(false)

    // Recreate plugin object (same id) and resource wrapper (same source) while loader is in flight.
    rerender(
      <FileViewer
        registry={buildStablePluginRegistry('v2')}
        resource={{ name: 'doc.custom', source: stableSource }}
      />
    )
    expect(loadCalls).toBe(1)
    expect(aborted).toBe(false)

    resolveLoad?.({ kind: 'text', text: 'Loaded Once' })
    expect(await screen.findByTestId('stable-body')).toBeTruthy()
    expect(screen.getByTestId('stable-body').textContent).toBe('v2:Loaded Once')

    // Recreating plugin object again after resolution must not re-invoke loader.
    rerender(
      <FileViewer
        registry={buildStablePluginRegistry('v3')}
        resource={{ name: 'doc.custom', source: stableSource }}
      />
    )
    expect(loadCalls).toBe(1)
    expect(screen.getByTestId('stable-body').textContent).toBe('v3:Loaded Once')
  })

  it('auto-recenters ZoomableStage pan when zooming back to <=102%, clears fitMode on Ctrl+wheel, and ignores 3+ touch pointers (P1-8)', () => {
    const { container } = render(
      <FileViewer
        resource={{
          name: 'diagram.png',
          mimeType: 'image/png',
          source: { kind: 'url', url: 'https://example.test/diagram.png' }
        }}
      />
    )
    const viewport = container.querySelector('[data-slot="zoom-viewport"]')
    const canvas = container.querySelector('[data-slot="zoom-canvas"]')
    expect(viewport).not.toBeNull()
    expect(canvas).not.toBeNull()
    if (!viewport || !canvas) return

    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 432 })
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 432 })
    Object.defineProperty(canvas, 'offsetWidth', { configurable: true, value: 200 })
    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 100 })

    // Fit page zooms to 200%; Ctrl+wheel clears fitMode so rotating does not snap zoom back.
    fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('200%')

    fireEvent(
      viewport,
      new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, bubbles: true, cancelable: true })
    )
    const wheelZoomText = container.querySelector('[data-slot="zoom-level"]')?.textContent
    expect(wheelZoomText).not.toBe('200%')

    fireEvent.click(screen.getByRole('button', { name: 'Rotate clockwise' }))
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe(wheelZoomText)

    // Pan while zoomed in.
    fireEvent.pointerDown(viewport, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 10,
      clientY: 10
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 90,
      clientY: 60
    })
    expect(canvas.getAttribute('style')).toContain('translate3d(80px, 50px, 0px)')

    // Adding a 2nd and 3rd touch pointer must not trigger a pan jump on pointer 3.
    fireEvent.pointerDown(viewport, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 120,
      clientY: 60
    })
    fireEvent.pointerDown(viewport, {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 150,
      clientY: 60
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 300,
      clientY: 200
    })
    expect(canvas.getAttribute('style')).toContain('translate3d(80px, 50px, 0px)')
    fireEvent.pointerUp(viewport, { pointerId: 3, pointerType: 'touch' })
    fireEvent.pointerUp(viewport, { pointerId: 2, pointerType: 'touch' })
    fireEvent.pointerUp(viewport, { pointerId: 1, pointerType: 'touch' })

    // Zooming back down to <= 1.02 via toolbar Zoom out auto-recenters pan to (0, 0).
    const zoomOutBtn = screen.getByRole('button', { name: 'Zoom out' })
    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(zoomOutBtn)
    }
    expect(canvas.getAttribute('style')).toContain('translate3d(0px, 0px, 0px)')
  })

  it('handles cross-realm ArrayBuffer and Uint8Array in copyToArrayBuffer (P1-8)', () => {
    const crossRealmBuffer: ArrayBuffer = runInNewContext('new Uint8Array([11, 22, 33, 44]).buffer')
    expect(crossRealmBuffer instanceof ArrayBuffer).toBe(false)
    const copiedFromBuffer = copyToArrayBuffer(crossRealmBuffer)
    expect(copiedFromBuffer instanceof ArrayBuffer).toBe(true)
    expect(Array.from(new Uint8Array(copiedFromBuffer))).toEqual([11, 22, 33, 44])

    const crossRealmSubarray: Uint8Array = runInNewContext(
      'new Uint8Array([1, 2, 3, 4, 5]).subarray(1, 4)'
    )
    const copiedFromView = copyToArrayBuffer(crossRealmSubarray)
    expect(copiedFromView instanceof ArrayBuffer).toBe(true)
    expect(Array.from(new Uint8Array(copiedFromView))).toEqual([2, 3, 4])
  })

  it('resets MediaViewer metadata when resolvedSource changes (P1-8)', () => {
    const { container, rerender } = render(
      <FileViewer
        resource={{
          id: 'vid-1',
          name: 'clip.mp4',
          mimeType: 'video/mp4',
          source: { kind: 'url', url: 'https://example.test/clip-1.mp4' }
        }}
      />
    )
    const video = container.querySelector('video')
    expect(video).not.toBeNull()
    if (!video) return
    Object.defineProperty(video, 'duration', { configurable: true, value: 125 })
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 })
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 })
    fireEvent.loadedMetadata(video)
    expect(container.querySelector('.kumi-media-details')?.textContent).toContain('1920 × 1080')
    expect(container.querySelector('.kumi-media-details')?.textContent).toContain('2:05')

    // Keep same resource id/name so MediaViewer stays mounted while resolvedSource changes.
    rerender(
      <FileViewer
        resource={{
          id: 'vid-1',
          name: 'clip.mp4',
          mimeType: 'video/mp4',
          source: { kind: 'url', url: 'https://example.test/clip-2.mp4' }
        }}
      />
    )
    const detailsAfter = container.querySelector('.kumi-media-details')?.textContent ?? ''
    expect(detailsAfter).not.toContain('1920 × 1080')
    expect(detailsAfter).not.toContain('2:05')
  })

  it('highlights matches across large multi-line text in linear time and navigates cleanly (P1-7)', () => {
    const lines = Array.from({ length: 600 }, (_, i) => `line-${i}: alpha foo alpha`)
    const { container } = render(
      <FileViewer
        resource={{
          name: 'large.txt',
          source: { kind: 'text', text: lines.join('\n') }
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'alpha' } })

    expect(screen.getByText('1 / 1200')).toBeTruthy()
    const marks = container.querySelectorAll('mark.kumi-find-mark')
    expect(marks).toHaveLength(1200)
    expect(marks[0]?.hasAttribute('data-active')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByText('2 / 1200')).toBeTruthy()
    expect(marks[0]?.hasAttribute('data-active')).toBe(false)
    expect(marks[1]?.hasAttribute('data-active')).toBe(true)
  })

  it('infers loading skeleton variant from filename when resource.extension is omitted (P2-5)', () => {
    const mockRegistry = createViewerRegistry().use({
      id: 'mock-office',
      canHandle: () => true,
      render: () => <div />
    })

    const { container, rerender } = render(
      <FileViewer
        registry={mockRegistry}
        resource={{
          id: 'no-ext-sheet',
          name: 'budget.xlsx',
          source: { kind: 'loader', load: pendingNeverSource }
        }}
      />
    )
    expect(
      container
        .querySelector('[data-slot="state"][data-state="loading"]')
        ?.getAttribute('data-loading-variant')
    ).toBe('sheet')

    rerender(
      <FileViewer
        registry={mockRegistry}
        resource={{
          id: 'no-ext-slide',
          name: 'roadmap.pptx',
          source: { kind: 'loader', load: pendingNeverSource }
        }}
      />
    )
    expect(
      container
        .querySelector('[data-slot="state"][data-state="loading"]')
        ?.getAttribute('data-loading-variant')
    ).toBe('slide')
  })

  it('renders non-interactive lightbox zoom readout inside an LTR zoom group', async () => {
    render(
      <FileViewer
        resource={{
          name: 'photo.png',
          source: { kind: 'url', url: 'https://example.test/photo.png' }
        }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    await screen.findByRole('button', { name: 'Exit fullscreen' })

    const zoomGroup = document.querySelector('[data-slot="lightbox-zoom-group"]')
    const zoomLevel = document.querySelector('[data-slot="lightbox-zoom-level"]')
    expect(zoomGroup?.classList.contains('kumi-viewer-zoom-group')).toBe(true)
    expect(zoomLevel?.classList.contains('kumi-lightbox-zoom-level')).toBe(true)
    expect(zoomLevel?.classList.contains('kumi-viewer-zoom-level')).toBe(false)
    expect(zoomLevel?.textContent).toBe('100%')
  })

  it('flattens Stage 2 loading overlay when renderLoading is not provided', () => {
    const plugin: ViewerPlugin = {
      id: 'kumi:test-stage2-flat',
      initialStatus: 'loading',
      canHandle: () => true,
      render: () => <div data-testid="flat-body">Body</div>
    }
    const registry = createViewerRegistry().use(plugin)
    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{ name: 'slow.bin', source: { kind: 'text', text: 'payload' } }}
      />
    )

    const loadingState = container.querySelector('[data-slot="state"][data-state="loading"]')
    expect(loadingState).not.toBeNull()
    expect(container.querySelector('.kumi-viewer-loading-overlay > .kumi-viewer-state')).toBeNull()
  })

  it('restores focus on ViewerFindBar Escape and ignores Enter while IME composing', () => {
    render(
      <FileViewer
        resource={{ name: 'notes.txt', source: { kind: 'text', text: 'alpha beta alpha' } }}
      />
    )

    const findButton = screen.getByRole('button', { name: 'Find in document' })
    findButton.focus()
    fireEvent.click(findButton)

    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    expect(screen.getByText('1 / 2')).toBeTruthy()

    // Enter during IME composition must not advance the match.
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(screen.getByText('1 / 2')).toBeTruthy()

    // Non-composing Enter advances the match.
    fireEvent.keyDown(input, { key: 'Enter', isComposing: false })
    expect(screen.getByText('2 / 2')).toBeTruthy()

    // Escape closes the find bar and restores focus to the trigger button.
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(document.activeElement).toBe(findButton)
  })

  it('resets uncontrolled zoom to defaultZoom when switching resource', () => {
    const zoomRegistry = createViewerRegistry().use({
      id: 'kumi:test-zoom-reset',
      capabilities: { zoom: true },
      canHandle: () => true,
      render: (ctx) => (
        <div>{ctx.resolvedSource.kind === 'text' ? ctx.resolvedSource.text : ''}</div>
      )
    })
    const { container, rerender } = render(
      <FileViewer
        registry={zoomRegistry}
        defaultZoom={1.25}
        resource={{ id: 'r1', name: 'one.txt', source: { kind: 'text', text: 'one' } }}
      />
    )

    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('125%')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).not.toBe('125%')

    rerender(
      <FileViewer
        registry={zoomRegistry}
        defaultZoom={1.25}
        resource={{ id: 'r2', name: 'two.txt', source: { kind: 'text', text: 'two' } }}
      />
    )
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('125%')
  })

  it('delegates useViewerToolbarActions and useViewerFindMatch to the latest closures across re-renders', () => {
    const calls: string[] = []

    function DynamicCallbackBody({ version }: { readonly version: number }): ReactNode {
      useViewerToolbarActions([
        {
          id: 'dynamic-act',
          label: 'Run',
          onSelect: () => {
            calls.push(`action:${version}`)
          }
        }
      ])
      useViewerFindMatch({
        totalMatches: 2,
        currentIndex: 0,
        onNext: () => {
          calls.push(`next:${version}`)
        },
        onPrevious: () => {
          calls.push(`prev:${version}`)
        }
      })
      return <div>v{version}</div>
    }

    const registry = createViewerRegistry().use({
      id: 'kumi:dynamic-callbacks',
      capabilities: { find: true },
      canHandle: () => true,
      render: (ctx) => (
        <DynamicCallbackBody
          version={ctx.resolvedSource.kind === 'text' ? Number(ctx.resolvedSource.text) : 0}
        />
      )
    })

    const { rerender } = render(
      <FileViewer
        registry={registry}
        resource={{ id: 'same', name: 'doc.dyn', source: { kind: 'text', text: '1' } }}
      />
    )

    rerender(
      <FileViewer
        registry={registry}
        resource={{ id: 'same', name: 'doc.dyn', source: { kind: 'text', text: '2' } }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))

    expect(calls).toEqual(['action:2', 'next:2', 'prev:2'])
  })

  it('auto-fits ZoomableStage content on initial layout respecting autoFitMaxZoom', () => {
    const origRO = globalThis.ResizeObserver
    const callbacks: Array<() => void> = []
    class MockRO {
      private readonly cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
        callbacks.push(this.cb)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockRO)

    try {
      // Oversized diagram with autoFitMaxZoom={1} scales down to fit container.
      const onOversizedZoom = vi.fn()
      const r1 = render(
        <ZoomableStage
          autoFit="contain"
          autoFitMaxZoom={1}
          autoFitKey="oversized"
          onZoomChange={onOversizedZoom}
        >
          <div>Wide</div>
        </ZoomableStage>
      )
      const vp1 = r1.container.querySelector('[data-slot="zoom-viewport"]') as HTMLElement
      const ct1 = r1.container.querySelector('[data-slot="zoom-canvas"]') as HTMLElement
      Object.defineProperty(vp1, 'clientWidth', { configurable: true, value: 512 })
      Object.defineProperty(vp1, 'clientHeight', { configurable: true, value: 432 })
      Object.defineProperty(ct1, 'offsetWidth', { configurable: true, value: 960 })
      Object.defineProperty(ct1, 'offsetHeight', { configurable: true, value: 400 })
      act(() => {
        callbacks[0]?.()
      })
      // usable width = 512 - 32 = 480; 480 / 960 = 0.5
      expect(onOversizedZoom).toHaveBeenCalledWith(0.5)

      // Small vector with autoFitMaxZoom={1.6} scales up capped at 1.6.
      const onSmallZoom = vi.fn()
      const r2 = render(
        <ZoomableStage
          autoFit="contain"
          autoFitMaxZoom={1.6}
          autoFitKey="small-svg"
          onZoomChange={onSmallZoom}
        >
          <div>Small</div>
        </ZoomableStage>
      )
      const vp2 = r2.container.querySelector('[data-slot="zoom-viewport"]') as HTMLElement
      const ct2 = r2.container.querySelector('[data-slot="zoom-canvas"]') as HTMLElement
      Object.defineProperty(vp2, 'clientWidth', { configurable: true, value: 1032 })
      Object.defineProperty(vp2, 'clientHeight', { configurable: true, value: 832 })
      Object.defineProperty(ct2, 'offsetWidth', { configurable: true, value: 400 })
      Object.defineProperty(ct2, 'offsetHeight', { configurable: true, value: 200 })
      act(() => {
        callbacks[1]?.()
      })
      expect(onSmallZoom).toHaveBeenCalledWith(1.6)
    } finally {
      vi.stubGlobal('ResizeObserver', origRO)
    }
  })

  it('clears findQuery when toggling Find closed via toolbar button, guards Escape during IME composition, and resets transient state synchronously on resource switch', () => {
    const seenZoomsByResource: Record<string, number[]> = {}
    const seenQueriesByResource: Record<string, string[]> = {}
    const registry = createViewerRegistry().use({
      id: 'kumi:spy-transient',
      capabilities: { zoom: true, find: true, rotate: true },
      canHandle: () => true,
      render: (ctx) => {
        const list = seenZoomsByResource[ctx.resource.name] ?? []
        list.push(ctx.zoom)
        seenZoomsByResource[ctx.resource.name] = list
        const qList = seenQueriesByResource[ctx.resource.name] ?? []
        qList.push(ctx.findQuery)
        seenQueriesByResource[ctx.resource.name] = qList
        return <div data-testid="spy-query">{ctx.findQuery}</div>
      }
    })

    const { rerender } = render(
      <FileViewer
        registry={registry}
        resource={{ id: 'r1', name: 'first.spy', source: { kind: 'text', text: 'one' } }}
      />
    )

    const findBtn = screen.getByRole('button', { name: 'Find in document' })
    fireEvent.click(findBtn)
    const searchInput = screen.getByRole('searchbox')
    fireEvent.change(searchInput, { target: { value: 'needle' } })
    expect(screen.getByTestId('spy-query').textContent).toBe('needle')

    // Escape during IME composition must not close Find bar.
    fireEvent.keyDown(searchInput, { key: 'Escape', isComposing: true })
    expect(screen.queryByRole('searchbox')).not.toBeNull()

    // Closing Find via toolbar toggle button clears findQuery immediately.
    fireEvent.click(findBtn)
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getByTestId('spy-query').textContent).toBe('')

    // Re-open Find, type query, zoom in, then switch resource -> new resource sees clean defaults on very first render.
    fireEvent.click(findBtn)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'stale' } })
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByRole('button', { name: 'Zoom (125%)' })).toBeTruthy()

    rerender(
      <FileViewer
        registry={registry}
        resource={{ id: 'r2', name: 'second.spy', source: { kind: 'text', text: 'two' } }}
      />
    )
    expect(seenZoomsByResource['second.spy']?.[0]).toBe(1)
    expect(seenQueriesByResource['second.spy']?.[0]).toBe('')
  })

  it('keeps explicitly clicked floating rail open on pointer leave until outside click or Escape', () => {
    vi.useFakeTimers()
    try {
      const registry = createViewerRegistry().use({
        id: 'test-explicit-rail',
        capabilities: { thumbnails: true },
        canHandle: () => true,
        render: () => <TestHoverRailBody />
      })

      const { container } = render(
        <FileViewer
          registry={registry}
          resource={{ name: 'deck.mock', source: { kind: 'text', text: 'slide' } }}
        />
      )

      const trigger = screen.getByRole('button', { name: 'Show navigation sidebar: Slides' })
      const railAside = container.querySelector('[data-slot="rail"]')

      fireEvent.click(trigger)
      expect(railAside?.hasAttribute('data-open')).toBe(true)

      // Moving pointer away must NOT auto-close a click-opened floating rail.
      fireEvent.pointerLeave(trigger, { pointerType: 'mouse', clientX: 600, clientY: 600 })
      fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 600, clientY: 600 })
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(railAside?.hasAttribute('data-open')).toBe(true)

      // Clicking outside dismisses it cleanly.
      fireEvent.pointerDown(document.body)
      expect(railAside?.hasAttribute('data-open')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves open tags across newlines in TextViewer multi-line highlightCode output', () => {
    const registry = createViewerRegistry().use(
      builtinViewerPlugins({
        text: {
          highlightCode: () =>
            '<span class="tok-comment">/* first line\n * second line\n */</span>\n<span class="tok-kw">const</span> a = 1'
        }
      })
    )

    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'sample.ts',
          source: { kind: 'text', text: '/* first line\n * second line\n */\nconst a = 1' }
        }}
      />
    )

    const lineContents = container.querySelectorAll('.kumi-text-content')
    expect(lineContents).toHaveLength(4)
    expect(lineContents[0]?.querySelector('span.tok-comment')?.textContent).toBe('/* first line')
    expect(lineContents[1]?.querySelector('span.tok-comment')?.textContent).toBe(' * second line')
    expect(lineContents[2]?.querySelector('span.tok-comment')?.textContent).toBe(' */')
    expect(lineContents[3]?.querySelector('span.tok-kw')?.textContent).toBe('const')
  })

  it('infers MIME type from extension for MediaViewer bytes sources without mimeType', () => {
    const blobSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-video-1')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    try {
      const { container } = render(
        <FileViewer
          resource={{
            name: 'demo.mp4',
            source: { kind: 'bytes', bytes: new Uint8Array([0, 0, 0, 24]) }
          }}
        />
      )
      const video = container.querySelector('video')
      expect(video?.getAttribute('src')).toBe('blob:kumi-video-1')
      expect(container.querySelector('.kumi-media-details')?.textContent).toContain('video/mp4')
      const createdBlob = blobSpy.mock.calls[0]?.[0]
      expect(createdBlob instanceof Blob && createdBlob.type).toBe('video/mp4')
    } finally {
      blobSpy.mockRestore()
      revokeSpy.mockRestore()
    }
  })

  it('ignores double-click zoom reset when ZoomableStage pannable is false and preserves pan on oversized content at <=100%', () => {
    const onZoomChange = vi.fn()
    const { container, rerender } = render(
      <ZoomableStage zoom={1.5} pannable={false} onZoomChange={onZoomChange}>
        <div>Locked</div>
      </ZoomableStage>
    )
    const viewport = container.querySelector('[data-slot="zoom-viewport"]')
    const canvas = container.querySelector('[data-slot="zoom-canvas"]')
    expect(viewport instanceof HTMLElement && canvas instanceof HTMLElement).toBe(true)
    if (!(viewport instanceof HTMLElement) || !(canvas instanceof HTMLElement)) {
      return
    }
    fireEvent.doubleClick(viewport)
    expect(onZoomChange).not.toHaveBeenCalled()

    // Large 2000x1000 content inside 500x400 viewport at zoom=0.5 (1000x500 > 500x400) keeps pan!
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 500 })
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(canvas, 'offsetWidth', { configurable: true, value: 2000 })
    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 1000 })

    rerender(
      <ZoomableStage zoom={0.6} pannable onZoomChange={onZoomChange}>
        <div>Oversized</div>
      </ZoomableStage>
    )
    fireEvent.pointerDown(viewport, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 0,
      clientY: 0
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 60,
      clientY: 40
    })
    fireEvent.pointerUp(viewport, { pointerId: 1, pointerType: 'mouse' })
    expect(canvas.getAttribute('style')).toContain('translate3d(60px, 40px, 0px)')

    rerender(
      <ZoomableStage zoom={0.5} pannable onZoomChange={onZoomChange}>
        <div>Oversized</div>
      </ZoomableStage>
    )
    expect(canvas.getAttribute('style')).toContain('translate3d(60px, 40px, 0px)')

    // Zooming down to 0.2 (400x200 <= 500x400) fits viewport -> auto-recenters pan to (0, 0).
    rerender(
      <ZoomableStage zoom={0.2} pannable onZoomChange={onZoomChange}>
        <div>Oversized</div>
      </ZoomableStage>
    )
    expect(canvas.getAttribute('style')).toContain('translate3d(0px, 0px, 0px)')
  })

  it('wires onFitWidth in ViewerToolbar button and zoom menu dropdown', async () => {
    const onFitWidth = vi.fn()
    render(
      <ViewerToolbar
        title="photo.png"
        capabilities={{ zoom: true }}
        zoom={1}
        onFitWidth={onFitWidth}
        onFitPage={() => {}}
        labels={DEFAULT_FILE_VIEWER_LABELS}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Fit width' }))
    expect(onFitWidth).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom (100%)' }))
    const fitWidthMenuItem = await screen.findByRole('menuitem', { name: 'Fit width' })
    fireEvent.click(fitWidthMenuItem)
    expect(onFitWidth).toHaveBeenCalledTimes(2)
  })

  it('applies VISUALLY_HIDDEN_STYLE inline on status live region when unstyled={true}', () => {
    const { container } = render(
      <FileViewer unstyled resource={{ name: 'a.txt', source: { kind: 'text', text: 'hello' } }} />
    )

    const status = container.querySelector('[role="status"]')
    expect(status).not.toBeNull()
    expect(status?.className).toBe('')
    expect(status?.getAttribute('style')).toContain('position: absolute')
    expect(status?.getAttribute('style')).toContain('overflow: hidden')
  })

  it('supports controlled railDocked and onRailDockedChange alongside defaultRailDocked', () => {
    const onRailDockedChange = vi.fn()
    const registry = createViewerRegistry().use({
      id: 'kumi:controlled-rail-test',
      capabilities: { outline: true },
      canHandle: () => true,
      render: () => <TestHoverRailBody />
    })
    const resource = { name: 'deck.test', source: { kind: 'text' as const, text: 'slides' } }

    const { container, rerender } = render(
      <FileViewer
        registry={registry}
        resource={resource}
        railDocked={false}
        onRailDockedChange={onRailDockedChange}
      />
    )

    expect(container.querySelector('[data-slot="rail"]')?.getAttribute('data-rail-mode')).toBe(
      'floating'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Slides' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dock sidebar' }))
    expect(onRailDockedChange).toHaveBeenCalledWith(true)
    // Remains controlled at false until parent updates prop.
    expect(container.querySelector('[data-slot="rail"]')?.getAttribute('data-rail-mode')).toBe(
      'floating'
    )

    rerender(
      <FileViewer
        registry={registry}
        resource={resource}
        railDocked={true}
        onRailDockedChange={onRailDockedChange}
      />
    )
    expect(container.querySelector('[data-slot="rail"]')?.getAttribute('data-rail-mode')).toBe(
      'docked'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undock sidebar' }))
    expect(onRailDockedChange).toHaveBeenCalledWith(false)
  })

  it('traps throwing highlightCode in TextViewer and falls back to plain lines', () => {
    const registry = createViewerRegistry().use(
      builtinViewerPlugins({
        text: {
          highlightCode: () => {
            throw new Error('highlighter crashed')
          }
        }
      })
    )

    render(
      <FileViewer
        registry={registry}
        resource={{ name: 'broken.ts', source: { kind: 'text', text: 'const ok = 1' } }}
      />
    )

    expect(screen.getByText('const ok = 1')).toBeTruthy()
  })

  it('wires custom labels across empty state, find match-case, rails, HtmlViewer, and TextViewer', () => {
    const customLabels = {
      emptyDescription: 'Aucun fichier',
      findMatchCase: 'Respecter la casse',
      pages: 'Pages FR',
      outline: 'Plan FR',
      emptyOutline: 'Aucun titre',
      emptyPages: 'Aucune page',
      expandOutlineItem: (label: string) => `Deplier ${label}`,
      collapseOutlineItem: (label: string) => `Replier ${label}`,
      pageNumber: (page: number) => `Page numero ${page}`,
      showHtmlSource: 'Voir source HTML',
      showRenderedHtml: 'Voir rendu HTML',
      showLineNumbers: 'Afficher numeros',
      hideLineNumbers: 'Masquer numeros',
      enableWordWrap: 'Activer retour',
      disableWordWrap: 'Desactiver retour',
      truncatedTextNotice: (shown: string, total: string) => `${shown} sur ${total}`,
      showFullText: 'Tout afficher'
    }

    const { rerender } = render(<FileViewer resource={null} labels={customLabels} />)
    expect(screen.getByText('Aucun fichier')).toBeTruthy()

    const textRegistry = createViewerRegistry().use(
      builtinViewerPlugins({ text: { maxCharacters: 5 } })
    )
    rerender(
      <FileViewer
        registry={textRegistry}
        resource={{ name: 'note.txt', source: { kind: 'text', text: 'abcdefghij' } }}
        labels={customLabels}
      />
    )
    expect(screen.getByRole('button', { name: 'Masquer numeros' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Activer retour' })).toBeTruthy()
    expect(screen.getByText('5 sur 10')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tout afficher' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    expect(screen.getByRole('button', { name: 'Respecter la casse' })).toBeTruthy()

    rerender(
      <FileViewer
        resource={{ name: 'page.html', source: { kind: 'text', text: '<p>Hi</p>' } }}
        labels={customLabels}
      />
    )
    const htmlToggle = screen.getByRole('button', { name: 'Voir source HTML' })
    fireEvent.click(htmlToggle)
    expect(screen.getByRole('button', { name: 'Voir rendu HTML' })).toBeTruthy()

    const { unmount: unmountOutline } = render(
      <ViewerOutlineRail
        items={[
          { id: 's1', label: 'Intro', level: 1, children: [{ id: 's2', label: 'Sub', level: 2 }] }
        ]}
        onSelect={() => {}}
        labels={customLabels}
      />
    )
    expect(screen.getByRole('navigation', { name: 'Plan FR' })).toBeTruthy()
    const collapseBtn = screen.getByRole('button', { name: 'Replier Intro' })
    fireEvent.click(collapseBtn)
    expect(screen.getByRole('button', { name: 'Deplier Intro' })).toBeTruthy()
    unmountOutline()

    render(
      <ViewerThumbnailRail
        items={[{ id: 'p1', pageNumber: 3 }]}
        onSelectPage={() => {}}
        labels={customLabels}
      />
    )
    expect(screen.getByRole('navigation', { name: 'Pages FR' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Page numero 3' })).toBeTruthy()
  })

  it('mounts blob ImageViewer and bytes MediaViewer without a blank ready frame', () => {
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValueOnce('blob:kumi-img-noblink')
      .mockReturnValueOnce('blob:kumi-vid-noblink')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const imageStatuses: string[] = []
    const mediaStatuses: string[] = []

    try {
      const { container: imgContainer } = render(
        <FileViewer
          onStatusChange={(s) => imageStatuses.push(s)}
          resource={{
            name: 'pic.png',
            source: {
              kind: 'blob',
              blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
            }
          }}
        />
      )
      expect(imgContainer.querySelector('img')?.getAttribute('src')).toBe('blob:kumi-img-noblink')
      expect(imageStatuses[imageStatuses.length - 1]).toBe('ready')

      const { container: mediaContainer } = render(
        <FileViewer
          onStatusChange={(s) => mediaStatuses.push(s)}
          resource={{
            name: 'clip.mp4',
            source: { kind: 'bytes', bytes: new Uint8Array([0, 1, 2]) }
          }}
        />
      )
      expect(mediaContainer.querySelector('video')?.getAttribute('src')).toBe(
        'blob:kumi-vid-noblink'
      )
      expect(mediaStatuses[mediaStatuses.length - 1]).toBe('ready')
    } finally {
      createSpy.mockRestore()
      revokeSpy.mockRestore()
    }
  })

  it('forwards ref, spreads rest props, and emits standalone data-kumi-scope on all 7 secondary public viewer components', () => {
    const toolbarRef = createRef<HTMLDivElement>()
    const findRef = createRef<HTMLDivElement>()
    const outlineRef = createRef<HTMLElement>()
    const thumbRef = createRef<HTMLElement>()
    const stateRef = createRef<HTMLDivElement>()
    const zoomRef = createRef<HTMLDivElement>()
    const lightboxRef = createRef<HTMLDivElement>()

    const { rerender } = render(
      <>
        <ViewerToolbar
          ref={toolbarRef}
          data-testid="sec-toolbar"
          title="notes.txt"
          zoom={1}
          labels={DEFAULT_FILE_VIEWER_LABELS}
        />
        <ViewerFindBar
          ref={findRef}
          data-testid="sec-find"
          open
          query="hello"
          onQueryChange={() => {}}
          caseSensitive={false}
          onCaseSensitiveChange={() => {}}
          onClose={() => {}}
          labels={DEFAULT_FILE_VIEWER_LABELS}
        />
        <ViewerOutlineRail
          ref={outlineRef}
          data-testid="sec-outline"
          items={[{ id: 'h1', label: 'Intro', level: 1 }]}
          onSelect={() => {}}
        />
        <ViewerThumbnailRail
          ref={thumbRef}
          data-testid="sec-thumb"
          items={[{ id: 'p1', pageNumber: 1 }]}
          onSelectPage={() => {}}
        />
        <ViewerStateView
          ref={stateRef}
          data-testid="sec-state"
          kind="empty"
          labels={DEFAULT_FILE_VIEWER_LABELS}
        />
        <ZoomableStage ref={zoomRef} data-testid="sec-zoom">
          <span>Stage child</span>
        </ZoomableStage>
        <LightboxOverlay
          ref={lightboxRef}
          data-testid="sec-lightbox"
          open
          onOpenChange={() => {}}
          title="photo.png"
          labels={DEFAULT_FILE_VIEWER_LABELS}
        >
          <span>Lightbox child</span>
        </LightboxOverlay>
      </>
    )

    const pairs = [
      ['sec-toolbar', toolbarRef],
      ['sec-find', findRef],
      ['sec-outline', outlineRef],
      ['sec-thumb', thumbRef],
      ['sec-state', stateRef],
      ['sec-zoom', zoomRef],
      ['sec-lightbox', lightboxRef]
    ] as const

    for (const [testId, refObj] of pairs) {
      const el = screen.getByTestId(testId)
      expect(refObj.current).toBe(el)
      expect(el.getAttribute('data-kumi-scope')).toBe('')
    }

    // Unstyled omits data-kumi-scope on all 7 secondary components while keeping ref & rest intact.
    rerender(
      <>
        <ViewerToolbar
          ref={toolbarRef}
          data-testid="sec-toolbar"
          title="notes.txt"
          zoom={1}
          labels={DEFAULT_FILE_VIEWER_LABELS}
          unstyled
        />
        <ViewerFindBar
          ref={findRef}
          data-testid="sec-find"
          open
          query="hello"
          onQueryChange={() => {}}
          caseSensitive={false}
          onCaseSensitiveChange={() => {}}
          onClose={() => {}}
          labels={DEFAULT_FILE_VIEWER_LABELS}
          unstyled
        />
        <ViewerOutlineRail
          ref={outlineRef}
          data-testid="sec-outline"
          items={[{ id: 'h1', label: 'Intro', level: 1 }]}
          onSelect={() => {}}
          unstyled
        />
        <ViewerThumbnailRail
          ref={thumbRef}
          data-testid="sec-thumb"
          items={[{ id: 'p1', pageNumber: 1 }]}
          onSelectPage={() => {}}
          unstyled
        />
        <ViewerStateView
          ref={stateRef}
          data-testid="sec-state"
          kind="empty"
          labels={DEFAULT_FILE_VIEWER_LABELS}
          unstyled
        />
        <ZoomableStage ref={zoomRef} data-testid="sec-zoom" unstyled>
          <span>Stage child</span>
        </ZoomableStage>
        <LightboxOverlay
          ref={lightboxRef}
          data-testid="sec-lightbox"
          open
          onOpenChange={() => {}}
          title="photo.png"
          labels={DEFAULT_FILE_VIEWER_LABELS}
          unstyled
        >
          <span>Lightbox child</span>
        </LightboxOverlay>
      </>
    )

    for (const [testId, refObj] of pairs) {
      const el = screen.getByTestId(testId)
      expect(refObj.current).toBe(el)
      expect(el.getAttribute('data-kumi-scope')).toBeNull()
    }
  })

  it('renders FileViewer cleanly during SSR renderToString without DOM globals', () => {
    const textHtml = renderToString(
      <FileViewer
        resource={{
          name: 'readme.txt',
          source: { kind: 'text', text: 'SSR rendered text content' }
        }}
      />
    )
    expect(textHtml).toContain('data-kumi-scope=""')
    expect(textHtml).toContain('readme.txt')
    expect(textHtml).toContain('SSR rendered text content')

    const emptyHtml = renderToString(<FileViewer resource={null} />)
    expect(emptyHtml).toContain('data-kumi-scope=""')
    expect(emptyHtml).toContain('No file selected')
  })
})

function pendingNeverSource(): Promise<{ readonly kind: 'text'; readonly text: string }> {
  return new Promise<{ readonly kind: 'text'; readonly text: string }>(() => {})
}

function TestHoverRailBody() {
  return (
    <>
      <ViewerRailPortal active totalItems={4} activeItem={2} title="Slides" countLabel="2 / 4">
        <div>Hover Rail Content</div>
      </ViewerRailPortal>
      <div>Slide Stage</div>
    </>
  )
}

function buildStablePluginRegistry(label: string) {
  return createViewerRegistry().use({
    id: 'kumi:standalone-stable',
    canHandle: () => true,
    render: (ctx) => (
      <div data-testid="stable-body">
        {label}:{ctx.resolvedSource.kind === 'text' ? ctx.resolvedSource.text : ''}
      </div>
    )
  })
}

function TestStatefulRailBody({ findQuery }: { readonly findQuery: string }) {
  const stageControls = useViewerStageControls()
  return (
    <>
      <ViewerRailPortal active totalItems={4} activeItem={2} title="Slides" countLabel="2 / 4">
        <div>Hover Rail Content</div>
      </ViewerRailPortal>
      <div>
        <span data-testid="stage-rotation">{stageControls.rotation}</span>
        <span data-testid="stage-fit">{stageControls.fitMode}</span>
        <span data-testid="stage-query">{findQuery}</span>
      </div>
    </>
  )
}
