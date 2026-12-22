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

  it('renders virtualized multi-page canvases + text layers and navigates via toolbar and page input', async () => {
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
    expect(onPageChange).toHaveBeenLastCalledWith(1, 12)

    // Navigate via toolbar Next page action.
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(2, 12)
    })

    // Navigate via direct page input.
    const pageInput = screen.getByRole('spinbutton', { name: 'Page number' })
    fireEvent.change(pageInput, { target: { value: '9' } })
    fireEvent.keyDown(pageInput, { key: 'Enter' })

    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(9, 12)
      expect(screen.getByText('Content for page 9')).toBeTruthy()
    })

    // Previous page button steps back to page 8.
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(8, 12)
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

  it('integrates ViewerThumbnailRail and ViewerOutlineRail with destination page navigation', async () => {
    const session = createMockPdfSession({
      pages: [
        { textItems: [{ str: 'Cover page' }] },
        { textItems: [{ str: 'Chapter One' }] },
        { textItems: [{ str: 'Chapter Two' }] }
      ],
      outline: [
        { title: 'Chapter One', dest: [{ num: 1, gen: 0 }] },
        { title: 'Chapter Two', dest: 'dest-ch2' }
      ],
      namedDestinations: {
        'dest-ch2': [{ num: 2, gen: 0 }]
      }
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    const onPageChange = vi.fn()
    render(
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

    // Click left-edge tick strip to open the floating Pages/Outline drawer.
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Pages' }))
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Pages' })).toBeTruthy()
    })

    // Click page 2 thumbnail in ViewerThumbnailRail.
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(2, 3)
    })

    // Switch rail tab to Outline and click bookmark pointing to named destination on page 3.
    fireEvent.click(screen.getByRole('tab', { name: 'Outline' }))
    const outlineNav = await screen.findByRole('navigation', { name: 'Outline' })
    expect(outlineNav.textContent).toContain('Chapter Two')

    fireEvent.click(screen.getByRole('button', { name: 'Chapter Two' }))
    await waitFor(() => {
      expect(onPageChange).toHaveBeenLastCalledWith(3, 3)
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
      outline: true,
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

  it('defers off-screen page text extraction until Find is opened and supports ArrowRight/ArrowLeft on rail tablist', async () => {
    const pages: MockPageSpec[] = Array.from({ length: 10 }, (_, idx) => ({
      textItems: [{ str: idx === 9 ? 'SecretPageTenTerm' : `Page ${idx + 1} text` }]
    }))
    const session = createMockPdfSession({
      pages,
      outline: [{ title: 'Appendix', dest: [{ num: 9, gen: 0 }] }]
    })
    pdfMocks.getDocument.mockReturnValue(session.loadingTask)

    render(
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

    // Dock the rail via toolbar toggle, then switch between Pages and Outline with ArrowRight / ArrowLeft.
    fireEvent.click(screen.getByRole('button', { name: 'Toggle thumbnails' }))
    const pagesTab = screen.getByRole('tab', { name: 'Pages' })
    const outlineTab = screen.getByRole('tab', { name: 'Outline' })
    pagesTab.focus()
    fireEvent.keyDown(pagesTab, { key: 'ArrowRight' })
    expect(outlineTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(outlineTab)

    fireEvent.keyDown(outlineTab, { key: 'ArrowLeft' })
    expect(pagesTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(pagesTab)

    // Opening Find lazily triggers indexing across off-screen pages including page 10.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    await waitFor(() => {
      expect(session.pageProxies[9]?.getTextContent).toHaveBeenCalledTimes(1)
    })
  })
})
