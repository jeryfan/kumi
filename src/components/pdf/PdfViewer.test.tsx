// Unit tests for PdfViewer and pdfViewerPlugin (offline worker validation, virtualization, cross-page find, rails, teardown).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'

interface MockPageSpec {
  readonly width?: number
  readonly height?: number
  readonly textItems: ReadonlyArray<{
    readonly str: string
    readonly transform?: readonly number[]
  }>
}

interface MockOutlineItemSpec {
  readonly title: string
  readonly dest: string | readonly unknown[] | null
  readonly items?: readonly MockOutlineItemSpec[]
}

const pdfMocks = vi.hoisted(() => {
  class MockRenderingCancelledException extends Error {
    constructor(msg = 'Rendering cancelled') {
      super(msg)
      this.name = 'RenderingCancelledException'
    }
  }

  return {
    getDocument: vi.fn(),
    createWorker: vi.fn(),
    workerOptions: {
      workerSrc: '',
      workerPort: null as Worker | null
    },
    MockRenderingCancelledException
  }
})

vi.mock('pdfjs-dist', () => ({
  getDocument: pdfMocks.getDocument,
  GlobalWorkerOptions: pdfMocks.workerOptions,
  PDFWorker: {
    create: pdfMocks.createWorker
  },
  RenderingCancelledException: pdfMocks.MockRenderingCancelledException
}))

import { PdfViewer, pdfViewerPlugin } from './index.js'

function createMockPdfSession(config: {
  readonly pages: readonly MockPageSpec[]
  readonly outline?: readonly MockOutlineItemSpec[]
  readonly namedDestinations?: Readonly<Record<string, readonly unknown[]>>
}) {
  const renderCalls: number[] = []
  const cleanupDoc = vi.fn(async () => undefined)
  const destroyTask = vi.fn(async () => undefined)

  const pageProxies = config.pages.map((spec, idx) => {
    const width = spec.width ?? 600
    const height = spec.height ?? 800
    return {
      pageNumber: idx + 1,
      getViewport: vi.fn(({ scale = 1 }: { readonly scale: number }) => ({
        width: width * scale,
        height: height * scale,
        scale,
        transform: [scale, 0, 0, -scale, 0, height * scale]
      })),
      getTextContent: vi.fn(async () => ({
        items: spec.textItems.map((item, i) => ({
          str: item.str,
          dir: 'ltr',
          transform: item.transform ? [...item.transform] : [12, 0, 0, 12, 40, 720 - i * 24],
          width: item.str.length * 6,
          height: 12,
          fontName: 'g_d0_f1',
          hasEOL: true
        })),
        styles: {},
        lang: null
      })),
      render: vi.fn(() => {
        renderCalls.push(idx + 1)
        return {
          promise: Promise.resolve(),
          cancel: vi.fn()
        }
      }),
      cleanup: vi.fn(() => true)
    }
  })

  const pdfDocument = {
    numPages: pageProxies.length,
    getPage: vi.fn(async (pageNumber: number) => {
      const found = pageProxies[pageNumber - 1]
      if (!found) {
        throw new Error(`Invalid page number ${pageNumber}`)
      }
      return found
    }),
    getOutline: vi.fn(async () => config.outline ?? []),
    getDestination: vi.fn(async (name: string) => config.namedDestinations?.[name] ?? null),
    getPageIndex: vi.fn(async (ref: { readonly num: number; readonly gen: number }) => ref.num),
    cleanup: cleanupDoc
  }

  const loadingTask = {
    promise: Promise.resolve(pdfDocument),
    destroy: destroyTask
  }

  return { loadingTask, pdfDocument, pageProxies, renderCalls, cleanupDoc, destroyTask }
}

beforeEach(() => {
  pdfMocks.getDocument.mockReset()
  pdfMocks.createWorker.mockReset()
  pdfMocks.workerOptions.workerSrc = ''
  pdfMocks.workerOptions.workerPort = null
})

afterEach(() => {
  cleanup()
})

describe('PdfViewer', () => {
  it('transitions explicitly to error state without CDN fallback when workerSrc is missing or invalid', async () => {
    const sampleBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])

    const { rerender } = render(
      <PdfViewer source={{ kind: 'bytes', bytes: sampleBytes }} name="missing-worker.pdf" />
    )

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('workerSrc')
    expect(pdfMocks.getDocument).not.toHaveBeenCalled()
    expect(pdfMocks.workerOptions.workerSrc).toBe('')

    rerender(
      <PdfViewer
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="blank-worker.pdf"
        workerSrc="   "
      />
    )
    const blankAlert = await screen.findByRole('alert')
    expect(blankAlert.textContent).toContain('Invalid PDF "workerSrc"')
    expect(pdfMocks.getDocument).not.toHaveBeenCalled()

    rerender(
      <PdfViewer
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="bad-scheme.pdf"
        workerSrc="javascript:alert(1)"
      />
    )
    const schemeAlert = await screen.findByRole('alert')
    expect(schemeAlert.textContent).toContain('Invalid PDF "workerSrc" scheme')
    expect(pdfMocks.getDocument).not.toHaveBeenCalled()
  })

  it('supports workerSrc factory (() => Worker), isolates caller ArrayBuffer, and terminates worker on unmount', async () => {
    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Factory worker PDF' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const fakePort = {
      postMessage: vi.fn(),
      terminate: vi.fn()
    }
    const fakePdfWorker = { destroy: vi.fn() }
    pdfMocks.createWorker.mockReturnValue(fakePdfWorker)

    const originalBuffer = new Uint8Array([1, 2, 3, 4, 5]).buffer

    const { unmount } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: originalBuffer }}
        name="factory.pdf"
        // Why: Test double providing the minimal Worker port surface validated by instantiateWorkerFactory.
        workerSrc={() => fakePort as unknown as Worker}
        cMapUrl="/assets/kumi-pdf/cmaps"
        standardFontDataUrl="/assets/kumi-pdf/standard_fonts"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Factory worker PDF')).toBeTruthy()
    })

    expect(pdfMocks.createWorker).toHaveBeenCalledWith({ port: fakePort })
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)
    const initArgs = pdfMocks.getDocument.mock.calls[0]?.[0] as {
      data: Uint8Array
      worker: unknown
      cMapUrl: string
      cMapPacked: boolean
      standardFontDataUrl: string
    }
    expect(initArgs.worker).toBe(fakePdfWorker)
    expect(initArgs.cMapUrl).toBe('/assets/kumi-pdf/cmaps/')
    expect(initArgs.cMapPacked).toBe(true)
    expect(initArgs.standardFontDataUrl).toBe('/assets/kumi-pdf/standard_fonts/')
    expect(initArgs.data.buffer).not.toBe(originalBuffer)
    expect(originalBuffer.byteLength).toBe(5)

    unmount()
    await waitFor(() => {
      expect(session.destroyTask).toHaveBeenCalledTimes(1)
      expect(fakePdfWorker.destroy).toHaveBeenCalledTimes(1)
      expect(fakePort.terminate).toHaveBeenCalledTimes(1)
    })
  })

  it('renders virtualized multi-page canvases + text layers and navigates via toolbar and keyboard without page-bar chrome', async () => {
    const pages: MockPageSpec[] = Array.from({ length: 12 }, (_, idx) => ({
      textItems: [{ str: `Content for page ${idx + 1}` }]
    }))
    const session = createMockPdfSession({ pages })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="manual.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={1}
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Content for page 1')).toBeTruthy()
    })

    // Virtualization: only pages within [currentPage - overscan, currentPage + overscan] are mounted (not all 12).
    const mountedPages = container.querySelectorAll('[data-slot="pdf-page"]')
    expect(mountedPages.length).toBeLessThanOrEqual(3)
    expect(container.querySelector('.kumi-pdf-text-layer')).not.toBeNull()
    expect(container.querySelector('[data-slot="pdf-page-bar"]')).toBeNull()
    expect(onPageChange).toHaveBeenLastCalledWith(1, 12)

    // Navigate via toolbar Next page action.
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(2, 12)
    })

    // Navigate via End / Home / Previous page keys & toolbar buttons.
    const pdfViewport = container.querySelector('[data-slot="pdf-viewer"]')
    expect(pdfViewport).not.toBeNull()
    if (pdfViewport) {
      fireEvent.keyDown(pdfViewport, { key: 'End' })
    }
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(12, 12)
      expect(screen.getByText('Content for page 12')).toBeTruthy()
    })

    // Previous page button steps back to page 11.
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(11, 12)
    })
  })

  it('supports cross-page search via ViewerFindBar, jumping pages and highlighting matches', async () => {
    const session = createMockPdfSession({
      pages: [
        { textItems: [{ str: 'Introduction overview' }] },
        { textItems: [{ str: 'Architecture Kumi engine' }] },
        { textItems: [{ str: 'Appendix Kumi reference' }] }
      ]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([1, 2, 3]) }}
        name="searchable.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={0}
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Introduction overview')).toBeTruthy()
    })

    // Open Find bar and search for term present on pages 2 and 3.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByPlaceholderText('Find...')
    fireEvent.change(findInput, { target: { value: 'kumi' } })

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy()
      expect(onPageChange).toHaveBeenLastCalledWith(2, 3)
    })

    const activeMarkPage2 = container.querySelector('.kumi-pdf-text-layer mark[data-active]')
    expect(activeMarkPage2?.textContent).toBe('Kumi')

    // Jump to next match on page 3.
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy()
      expect(onPageChange).toHaveBeenLastCalledWith(3, 3)
    })

    const activeMarkPage3 = container.querySelector('.kumi-pdf-text-layer mark[data-active]')
    expect(activeMarkPage3?.textContent).toBe('Kumi')
  })

  it('opens thumbnails-only floating rail via left-edge ticks without Outline tabs or redundant header counts', async () => {
    const session = createMockPdfSession({
      pages: [
        { textItems: [{ str: 'Cover page' }] },
        { textItems: [{ str: 'Chapter One' }] },
        { textItems: [{ str: 'Chapter Two' }] }
      ]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([1, 2, 3]) }}
        name="book.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Show navigation sidebar: Pages' })).toBeTruthy()
    })

    // No left-of-filename toolbar toggle button and no standalone Actual size button.
    expect(screen.queryByRole('button', { name: 'Toggle thumbnails' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Actual size' })).toBeNull()

    // Click left-edge tick strip to open the minimal thumbnails-only drawer.
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Pages' }))
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Pages' })).toBeTruthy()
    })
    expect(screen.queryByRole('tab', { name: 'Outline' })).toBeNull()
    expect(screen.queryByText(/Pages \d+ \/ \d+/)).toBeNull()
    expect(container.querySelector('.kumi-viewer-rail-chrome[data-minimal]')).not.toBeNull()

    // Click page 2 thumbnail in ViewerThumbnailRail.
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(2, 3)
    })
  })

  it('destroys previous loadingTask and cleans up document when switching resources', async () => {
    const session1 = createMockPdfSession({
      pages: [{ textItems: [{ str: 'First PDF' }] }]
    })
    const session2 = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Second PDF' }] }]
    })
    pdfMocks.getDocument
      .mockReturnValueOnce(session1.loadingTask)
      .mockReturnValueOnce(session2.loadingTask)

    const { rerender } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([1]) }}
        name="first.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('First PDF')).toBeTruthy()
    })

    rerender(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([2]) }}
        name="second.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Second PDF')).toBeTruthy()
      expect(session1.cleanupDoc).toHaveBeenCalledTimes(1)
      expect(session1.destroyTask).toHaveBeenCalledTimes(1)
    })
  })

  it('exposes pdfViewerPlugin with initialStatus="loading", standalone rendering without KumiProvider, and ref/scope contract', async () => {
    const plugin = pdfViewerPlugin({ workerSrc: '/assets/kumi-pdf/pdf.worker.min.mjs' })
    expect(plugin.id).toBe('kumi:pdf')
    expect(plugin.initialStatus).toBe('loading')
    expect(plugin.capabilities).toEqual({
      zoom: true,
      rotate: true,
      find: true,
      thumbnails: true,
      fullscreen: true
    })
    expect(
      plugin.canHandle({ name: 'report.pdf', source: { kind: 'bytes', bytes: new Uint8Array() } })
    ).toBe(true)
    expect(
      plugin.canHandle({
        name: 'download',
        mimeType: 'application/pdf',
        source: { kind: 'bytes', bytes: new Uint8Array() }
      })
    ).toBe(true)
    expect(plugin.canHandle({ name: 'notes.txt', source: { kind: 'text', text: 'hello' } })).toBe(
      false
    )

    // Verify FileViewer mounts in loading state with zero ready flash before promise resolves.
    let resolveDoc: ((doc: unknown) => void) | undefined
    const pendingTask = {
      promise: new Promise((resolve) => {
        resolveDoc = resolve
      }),
      destroy: vi.fn(async () => undefined)
    }
    pdfMocks.getDocument.mockReturnValue(pendingTask)

    const statusEvents: string[] = []
    const rootRef = createRef<HTMLDivElement>()
    const registry = createViewerRegistry().use(plugin)

    const { container } = render(
      <FileViewer
        ref={rootRef}
        data-testid="pdf-shell"
        registry={registry}
        resource={{
          name: 'quarterly.pdf',
          source: { kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }
        }}
        onStatusChange={(status) => {
          statusEvents.push(status)
        }}
      />
    )

    const root = screen.getByTestId('pdf-shell')
    expect(rootRef.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.getAttribute('data-viewer-status')).toBe('loading')
    expect(statusEvents).toEqual(['loading'])

    const resolvedSession = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Quarterly numbers' }] }]
    })
    resolveDoc?.(resolvedSession.pdfDocument)

    await waitFor(() => {
      expect(screen.getByText('Quarterly numbers')).toBeTruthy()
      expect(container.querySelector('[data-viewer-status="ready"]')).not.toBeNull()
    })
    expect(statusEvents).toEqual(['loading', 'ready'])
  })

  it('transitions to error when workerSrc factory throws or returns non-Worker, and honors unstyled mode', async () => {
    const sampleBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    const { rerender, container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="bad-factory.pdf"
        workerSrc={() => {
          throw new Error('Worker bundle blocked by CSP')
        }}
      />
    )

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Worker bundle blocked by CSP')

    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Unstyled PDF text' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    rerender(
      <PdfViewer
        data-testid="pdf-unstyled"
        unstyled
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="unstyled.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Unstyled PDF text')).toBeTruthy()
    })

    const root = screen.getByTestId('pdf-unstyled')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)
    expect(container.querySelector('.kumi-pdf-viewer')).toBeNull()
    expect(container.querySelector('[data-slot="pdf-text-layer"]')).not.toBeNull()
  })

  it('defers off-screen page text extraction until Find is opened and fits a single page on Fit page', async () => {
    const pages: MockPageSpec[] = Array.from({ length: 10 }, (_, idx) => ({
      width: 600,
      height: 800,
      textItems: [{ str: idx === 9 ? 'SecretPageTenTerm' : `Page ${idx + 1} text` }]
    }))
    const session = createMockPdfSession({ pages })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="long.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={0}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Page 1 text')).toBeTruthy()
    })

    // Off-screen page 10 must not be indexed before Find is opened.
    expect(session.pageProxies[9]?.getTextContent).not.toHaveBeenCalled()

    // Fit page computes ratio against ONE 600x800 page (never shrinking the 10-page stack).
    const scrollViewport = container.querySelector('.kumi-pdf-scroll-viewport')
    expect(scrollViewport).not.toBeNull()
    if (scrollViewport) {
      vi.spyOn(scrollViewport, 'clientWidth', 'get').mockReturnValue(900)
      vi.spyOn(scrollViewport, 'clientHeight', 'get').mockReturnValue(600)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))
    await waitFor(() => {
      // 600 / 800 = 75% (rather than 600 / 8000 = 8%!)
      expect(screen.getByRole('button', { name: 'Zoom (75%)' }).textContent).toBe('75%')
    })

    // Opening the zoom preset pill dropdown and selecting 100% resets cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom (75%)' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: '100%' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Zoom (100%)' }).textContent).toBe('100%')
    })

    // Opening Find lazily triggers indexing across off-screen pages including page 10.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    await waitFor(() => {
      expect(session.pageProxies[9]?.getTextContent).toHaveBeenCalledTimes(1)
    })
  })

  it('does not snap the user back to active Find match when navigating pages freely (P0-6)', async () => {
    const session = createMockPdfSession({
      pages: [
        { textItems: [{ str: 'Cover page' }] },
        { textItems: [{ str: 'Target alpha match' }] },
        { textItems: [{ str: 'Target beta match' }] }
      ]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([1, 2, 3]) }}
        name="find-free-nav.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={0}
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Cover page')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'Target' } })

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy()
      expect(onPageChange).toHaveBeenLastCalledWith(2, 3)
      expect(screen.getByRole('button', { name: 'Previous page' }).hasAttribute('disabled')).toBe(
        false
      )
    })

    // User manually navigates back to page 1 while Find stays open -> must NOT snap back to page 2!
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(1, 3)
      expect(screen.getByText('Cover page')).toBeTruthy()
    })

    // Clicking Next match still jumps to match 2 on page 3.
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy()
      expect(onPageChange).toHaveBeenLastCalledWith(3, 3)
    })
  })

  it('does not destroy or re-parse the PDF when inline workerSrc factory, onPageChange, or defaultPage change (P1-2)', async () => {
    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Stable document' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)
    const fakePort = { postMessage: vi.fn(), terminate: vi.fn() }
    const fakePdfWorker = { destroy: vi.fn() }
    pdfMocks.createWorker.mockReturnValue(fakePdfWorker)

    const source = { kind: 'bytes' as const, bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }

    const { rerender } = render(
      <PdfViewer
        source={source}
        name="stable.pdf"
        // Why: Test double satisfying Worker port contract for factory stabilization test.
        workerSrc={() => fakePort as unknown as Worker}
        defaultPage={1}
        onPageChange={() => {}}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Stable document')).toBeTruthy()
    })
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)

    rerender(
      <PdfViewer
        source={source}
        name="stable.pdf"
        // Why: New inline factory reference simulating parent component re-render.
        workerSrc={() => fakePort as unknown as Worker}
        defaultPage={2}
        onPageChange={() => {}}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Stable document')).toBeTruthy()
    })
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)
    expect(session.destroyTask).not.toHaveBeenCalled()
  })

  it('scrolls to defaultPage > 1, preserves scroll on zoom without cleaning up pageProxy, focuses scroll stage, and rotates via pdf.js viewport (P1-3)', async () => {
    const pageProxyList = Array.from({ length: 4 }, (_, idx) => ({
      pageNumber: idx + 1,
      rotate: 0,
      getViewport: vi.fn(
        ({ scale = 1, rotation = 0 }: { readonly scale: number; readonly rotation?: number }) => {
          const norm = ((rotation % 360) + 360) % 360
          const swapped = norm === 90 || norm === 270
          const w = (swapped ? 800 : 600) * scale
          const h = (swapped ? 600 : 800) * scale
          return { width: w, height: h, scale, transform: [scale, 0, 0, -scale, 0, h] }
        }
      ),
      getTextContent: vi.fn(async () => ({
        items: [
          {
            str: `Page ${idx + 1} body`,
            dir: 'ltr',
            transform: [12, 0, 0, 12, 40, 720],
            width: 80,
            height: 12,
            fontName: 'g_d0_f1',
            hasEOL: true
          }
        ],
        styles: {},
        lang: null
      })),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
      cleanup: vi.fn(() => true)
    }))

    const pdfDocument = {
      numPages: pageProxyList.length,
      getPage: vi.fn(async (n: number) => pageProxyList[n - 1]),
      cleanup: vi.fn(async () => undefined)
    }
    pdfMocks.getDocument.mockReturnValue({
      promise: Promise.resolve(pdfDocument),
      destroy: vi.fn(async () => undefined)
    })

    const { container, unmount } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="rotated.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        defaultPage={3}
        overscan={0}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Page 3 body')).toBeTruthy()
    })

    const scrollViewport = container.querySelector(
      '[data-slot="pdf-scroll-viewport"]'
    ) as HTMLElement
    expect(scrollViewport.getAttribute('tabindex')).toBe('0')
    // (3 - 1) * (800 + 24) = 1648
    expect(scrollViewport.scrollTop).toBe(1648)

    // Zooming in rescales scrollTop proportionally and must NOT call pageProxy.cleanup().
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    await waitFor(() => {
      // Stride changes 824 -> 1024; round(1648 * 1024 / 824) = 2048
      expect(scrollViewport.scrollTop).toBe(2048)
    })
    expect(pageProxyList[2]?.cleanup).not.toHaveBeenCalled()

    // Rotate 90deg passes rotation to pdf.js getViewport (no CSS transform: rotate) and swaps stack width.
    fireEvent.click(screen.getByRole('button', { name: 'Rotate clockwise' }))
    await waitFor(() => {
      const pageEl = container.querySelector(
        '[data-slot="pdf-page"][data-page-number="3"]'
      ) as HTMLElement | null
      expect(pageEl?.style.transform).toBe('')
      expect(pageEl?.style.width).toBe('1000px') // 800 * 1.25
      expect(pageEl?.style.height).toBe('750px') // 600 * 1.25
    })
    expect(pageProxyList[2]?.getViewport).toHaveBeenCalledWith(
      expect.objectContaining({ rotation: 90 })
    )
    expect(pageProxyList[2]?.cleanup).not.toHaveBeenCalled()

    // Unmount triggers pageProxy.cleanup().
    unmount()
    expect(pageProxyList[2]?.cleanup).toHaveBeenCalledTimes(1)
  })

  it('tears down worker on load error, serializes canvas renders, skips Lightbox proxy cleanup, computes mixed-size page offsets, and scrolls same-page matches', async () => {
    // 1) Worker teardown on load error (prevents worker leaks on corrupted PDFs).
    const fakePort = { postMessage: vi.fn(), terminate: vi.fn() }
    const fakePdfWorker = { destroy: vi.fn() }
    pdfMocks.createWorker.mockReturnValue(fakePdfWorker)
    const destroyFailedTask = vi.fn(async () => undefined)
    pdfMocks.getDocument.mockReturnValueOnce({
      promise: Promise.reject(new Error('Corrupted PDF header')),
      destroy: destroyFailedTask
    })

    const errRender = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([1, 2, 3]) }}
        name="corrupt.pdf"
        // Why: Minimal Worker port double for teardown verification.
        workerSrc={() => fakePort as unknown as Worker}
      />
    )
    expect(await screen.findByRole('alert')).toBeTruthy()
    await waitFor(() => {
      expect(destroyFailedTask).toHaveBeenCalledTimes(1)
      expect(fakePdfWorker.destroy).toHaveBeenCalledTimes(1)
      expect(fakePort.terminate).toHaveBeenCalledTimes(1)
    })
    errRender.unmount()

    // 2) Mixed portrait/landscape layout + serialized per-canvas render + Lightbox skipCleanupOnUnmount + same-page mark scrollIntoView.
    let activeCanvasRenders = 0
    let maxConcurrentRenders = 0
    let cancelResolve: (() => void) | undefined

    const mixedSpecs: readonly MockPageSpec[] = [
      {
        width: 600,
        height: 800,
        textItems: [{ str: 'Match one on page 1' }, { str: 'Match two on page 1' }]
      },
      { width: 900, height: 500, textItems: [{ str: 'Landscape page 2' }] },
      { width: 600, height: 800, textItems: [{ str: 'Portrait page 3' }] }
    ]
    const session = createMockPdfSession({ pages: mixedSpecs })

    // Instrument page 1 render to stay pending until cancelled on first call, verifying serialization.
    let page1RenderCount = 0
    session.pageProxies[0]?.render.mockImplementation(() => {
      page1RenderCount += 1
      activeCanvasRenders += 1
      maxConcurrentRenders = Math.max(maxConcurrentRenders, activeCanvasRenders)
      if (page1RenderCount === 1) {
        let rejectFn: ((err: Error) => void) | undefined
        const promise = new Promise<void>((_res, rej) => {
          rejectFn = rej
        }).finally(() => {
          activeCanvasRenders -= 1
        })
        return {
          promise,
          cancel: vi.fn(() => {
            cancelResolve = () => rejectFn?.(new pdfMocks.MockRenderingCancelledException())
            setTimeout(() => cancelResolve?.(), 5)
          })
        }
      }
      const promise = Promise.resolve().finally(() => {
        activeCanvasRenders -= 1
      })
      return { promise, cancel: vi.fn() }
    })

    pdfMocks.getDocument.mockReturnValueOnce(session.loadingTask)

    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="mixed.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={2}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Landscape page 2')).toBeTruthy()
      expect(screen.getByText('Portrait page 3')).toBeTruthy()
    })

    // Trigger rapid zoom change while render 1 is still pending -> render 2 must wait for cancel settle.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    await waitFor(() => {
      expect(page1RenderCount).toBeGreaterThanOrEqual(2)
    })
    expect(maxConcurrentRenders).toBe(1)

    // Reset zoom to 100% and verify cumulative non-overlapping topOffsets:
    // Page 1: top=0, h=800; Page 2: top=824, h=500; Page 3: top=1348 (not 1648!).
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    await waitFor(() => {
      const p2 = container.querySelector('[data-slot="pdf-page"][data-page-number="2"]')
      const p3 = container.querySelector('[data-slot="pdf-page"][data-page-number="3"]')
      expect(p2?.getAttribute('style')).toContain('top: 824px')
      expect(p3?.getAttribute('style')).toContain('top: 1348px')
    })

    // Opening and closing Lightbox must NOT call pageProxy.cleanup() on page 1.
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const exitBtn = await screen.findByRole('button', { name: 'Exit fullscreen' })
    fireEvent.click(exitBtn)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Exit fullscreen' })).toBeNull()
    })
    expect(session.pageProxies[0]?.cleanup).not.toHaveBeenCalled()

    // Stepping through two matches on the same page calls scrollIntoView on the active mark.
    const scrollSpy = vi.fn()
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'Match' } })
    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy()
    })
    const marks = container.querySelectorAll('[data-slot="pdf-text-layer"] mark')
    expect(marks).toHaveLength(2)
    if (marks[1]) {
      marks[1].scrollIntoView = scrollSpy
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy()
      expect(scrollSpy).toHaveBeenCalled()
    })
  })

  it('re-renders Lightbox canvas crisply at live zoom without CSS double-scaling', async () => {
    const session = createMockPdfSession({
      pages: [{ width: 600, height: 800, textItems: [{ str: 'Crisp Lightbox PDF' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="crisp.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        defaultZoom={2}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Crisp Lightbox PDF')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const dialog = await screen.findByRole('dialog')

    await waitFor(() => {
      const lightboxPage = dialog.querySelector('[data-slot="pdf-page"]') as HTMLElement | null
      const lightboxCanvas = dialog.querySelector('canvas') as HTMLCanvasElement | null
      expect(lightboxPage).not.toBeNull()
      expect(lightboxCanvas).not.toBeNull()
      // Backing pixel buffer rasterizes at live 2x zoom (1200x1600 at dpr=1) for crisp text.
      expect(lightboxCanvas?.width).toBe(1200)
      expect(lightboxCanvas?.height).toBe(1600)
      // CSS display box stays at 1x (600x800) so LightboxOverlay's ZoomableStage scale(2) does not double-scale.
      expect(lightboxPage?.style.width).toBe('600px')
      expect(lightboxPage?.style.height).toBe('800px')
      expect(lightboxCanvas?.style.width).toBe('600px')
      expect(lightboxCanvas?.style.height).toBe('800px')
    })

    // Zooming in inside Lightbox (2.0 -> 2.25) re-renders the canvas backing store at 2.25x while keeping 1x layout box.
    const lightboxZoomIn = dialog.querySelector('button[aria-label="Zoom in"]')
    expect(lightboxZoomIn).not.toBeNull()
    if (lightboxZoomIn) {
      fireEvent.click(lightboxZoomIn)
    }

    await waitFor(() => {
      const lightboxCanvas = dialog.querySelector('canvas') as HTMLCanvasElement | null
      const lightboxPage = dialog.querySelector('[data-slot="pdf-page"]') as HTMLElement | null
      expect(lightboxCanvas?.width).toBe(1350)
      expect(lightboxCanvas?.height).toBe(1800)
      expect(lightboxPage?.style.width).toBe('600px')
      expect(lightboxPage?.style.height).toBe('800px')
    })
  })

  it('exposes role="region" and accessible label on the focusable scroll viewport', async () => {
    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Accessible PDF region' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="a11y.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Accessible PDF region')).toBeTruthy()
    })

    const region = screen.getByRole('region', { name: 'PDF document' })
    expect(region).toBe(container.querySelector('[data-slot="pdf-scroll-viewport"]'))
    expect(region.getAttribute('tabindex')).toBe('0')
  })

  it('supports controlled page alongside defaultPage and onPageChange without internal mutation', async () => {
    const pages: MockPageSpec[] = Array.from({ length: 5 }, (_, idx) => ({
      width: 600,
      height: 800,
      textItems: [{ str: `Controlled page ${idx + 1}` }]
    }))
    const session = createMockPdfSession({ pages })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    const source = { kind: 'bytes' as const, bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }

    const { container, rerender } = render(
      <PdfViewer
        source={source}
        name="controlled.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={0}
        page={2}
        defaultPage={1}
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Controlled page 2')).toBeTruthy()
    })
    const scrollViewport = container.querySelector(
      '[data-slot="pdf-scroll-viewport"]'
    ) as HTMLElement
    // Starts at controlled page 2 (offset 824) and does not echo onPageChange on initial mount.
    expect(scrollViewport.scrollTop).toBe(824)
    expect(onPageChange).not.toHaveBeenCalled()

    // Clicking Next page requests page 3 via onPageChange, keeping UI on page 2 until host updates `page`.
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenLastCalledWith(3, 5)
    expect(
      container
        .querySelector('[data-slot="pdf-page"][data-current]')
        ?.getAttribute('data-page-number')
    ).toBe('2')

    // Host updates controlled `page` to 4 -> viewer renders page 4, syncs scrollTop, and does not echo onPageChange.
    rerender(
      <PdfViewer
        source={source}
        name="controlled.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={0}
        page={4}
        defaultPage={1}
        onPageChange={onPageChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Controlled page 4')).toBeTruthy()
    })
    expect(scrollViewport.scrollTop).toBe(3 * 824)
    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)
  })

  it('wires custom labels overrides across toolbar, scroll region, pages, thumbnails, and Lightbox', async () => {
    const session = createMockPdfSession({
      pages: [
        { textItems: [{ str: 'Localized PDF page 1' }] },
        { textItems: [{ str: 'Localized PDF page 2' }] }
      ]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="handbuch.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        labels={{
          previousPage: 'Vorherige Seite',
          nextPage: 'Nächste Seite',
          pages: 'Seiten',
          noPages: 'Keine Seiten',
          documentRegion: 'PDF-Dokument',
          pageLabel: (n) => `Seite ${n}`,
          lightboxTitle: (name, n, total) => `${name} (${n} von ${total})`,
          fullscreen: 'Vollbild',
          exitFullscreen: 'Vollbild schließen'
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Localized PDF page 1')).toBeTruthy()
    })

    expect(screen.getByRole('button', { name: 'Vorherige Seite' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nächste Seite' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'PDF-Dokument' })).toBeTruthy()
    expect(document.querySelector('canvas[aria-label="Seite 1"]')).not.toBeNull()

    // Thumbnail rail uses custom pages & pageLabel overrides.
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Seiten' }))
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Seiten' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Seite 2' })).toBeTruthy()
    })

    // Lightbox uses custom lightboxTitle override.
    fireEvent.click(screen.getByRole('button', { name: 'Vollbild' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('handbuch.pdf (1 von 2)')
  })

  it('latches full text indexing without restarting on each findQuery keystroke (P1-5)', async () => {
    const pages: MockPageSpec[] = Array.from({ length: 8 }, (_, idx) => ({
      textItems: [{ str: `Page ${idx + 1} alphabetical telemetry` }]
    }))
    const session = createMockPdfSession({ pages })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="keystroke-index.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
        overscan={1}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Page 1 alphabetical telemetry')).toBeTruthy()
    })
    expect(session.pageProxies[7]?.getTextContent).not.toHaveBeenCalled()

    // Open Find and rapidly type multiple keystrokes: off-screen page 8 must only be indexed once.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByPlaceholderText('Find...')
    fireEvent.change(findInput, { target: { value: 'a' } })
    fireEvent.change(findInput, { target: { value: 'al' } })
    fireEvent.change(findInput, { target: { value: 'alp' } })
    fireEvent.change(findInput, { target: { value: 'alph' } })
    fireEvent.change(findInput, { target: { value: 'alphabetical' } })

    await waitFor(() => {
      expect(session.pageProxies[7]?.getTextContent).toHaveBeenCalledTimes(1)
      expect(screen.getByText('1 / 8')).toBeTruthy()
    })
  })

  it('surfaces non-cancel page render errors on the page tile with a working Retry control (P1-5)', async () => {
    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Recoverable page' }] }]
    })
    const page1 = session.pageProxies[0]
    let failOnce = true
    if (page1) {
      page1.render = vi.fn(() => {
        if (failOnce) {
          failOnce = false
          return {
            promise: Promise.reject(new Error('Corrupt page stream')),
            cancel: vi.fn()
          }
        }
        return {
          promise: Promise.resolve(),
          cancel: vi.fn()
        }
      })
    }
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const { container } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }}
        name="broken-page.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    const pageAlert = await screen.findByRole('alert')
    expect(pageAlert.getAttribute('data-slot')).toBe('pdf-page-error')
    expect(pageAlert.textContent).toContain('Corrupt page stream')

    // Clicking Retry re-renders the page tile and clears the error overlay.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(container.querySelector('[data-slot="pdf-page-error"]')).toBeNull()
    })
    expect(page1?.render).toHaveBeenCalledTimes(2)
  })

  it('stabilizes inline source props so parent re-renders do not reload PDF or restart workers', async () => {
    const sampleBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    const session = createMockPdfSession({
      pages: [{ textItems: [{ str: 'Inline Stable PDF' }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const { rerender } = render(
      <PdfViewer
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="inline-stable.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Inline Stable PDF')).toBeTruthy()
    })
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)

    // Fresh inline source object with identical bytes reference must NOT trigger another getDocument().
    rerender(
      <PdfViewer
        source={{ kind: 'bytes', bytes: sampleBytes }}
        name="inline-stable.pdf"
        workerSrc="/assets/kumi-pdf/pdf.worker.min.mjs"
      />
    )
    await Promise.resolve()
    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1)
  })
})
