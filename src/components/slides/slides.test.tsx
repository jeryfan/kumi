// Unit and integration tests for SlidesViewer, slidesViewerPlugin, parsePptx, and createSlidesWorkerHandler (never imports worker.ts).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { XmlParseError } from '../viewer/xml.js'
import {
  createSlidesWorkerHandler,
  parsePptx,
  SlidesParseError,
  SlidesViewer,
  slidesViewerPlugin,
  validateZipEntryPath,
  type SlidesWorkerRequest,
  type SlidesWorkerResponse
} from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const MINIMAL_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89
])

async function buildZipArchive(
  entries: ReadonlyArray<readonly [path: string, content: string | Uint8Array]>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new Uint8ArrayWriter()
  const zip = new ZipWriter(writer, { useWebWorkers: false })
  for (const [path, content] of entries) {
    if (typeof content === 'string') {
      await zip.add(path, new TextReader(content), { useWebWorkers: false })
    } else {
      await zip.add(path, new Uint8ArrayReader(content), { useWebWorkers: false })
    }
  }
  await zip.close()
  return writer.getData()
}

async function createSamplePptx(): Promise<Uint8Array<ArrayBuffer>> {
  const presentationXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId1"/>
        <p:sldId id="257" r:id="rId2"/>
      </p:sldIdLst>
      <p:sldSz cx="9144000" cy="5143500"/>
    </p:presentation>`

  const presentationRels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
    </Relationships>`

  const slide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:cSld>
        <p:spTree>
          <p:sp>
            <p:nvSpPr>
              <p:cNvPr id="2" name="Title 1"/>
              <p:nvPr><p:ph type="title"/></p:nvPr>
            </p:nvSpPr>
            <p:txBody>
              <a:p><a:r><a:rPr b="1"/><a:t>Quarterly Review</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr>
              <p:cNvPr id="3" name="Content"/>
              <p:nvPr/>
            </p:nvSpPr>
            <p:txBody>
              <a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr><a:r><a:t>Revenue grew 24%</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="4" name="Chart Snapshot" descr="Revenue snapshot"/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
          </p:pic>
          <p:graphicFrame>
            <a:graphic>
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
                <a:tbl>
                  <a:tr>
                    <a:tc><a:txBody><a:p><a:r><a:t>Metric</a:t></a:r></a:p></a:txBody></a:tc>
                    <a:tc><a:txBody><a:p><a:r><a:t>Q4</a:t></a:r></a:p></a:txBody></a:tc>
                  </a:tr>
                  <a:tr>
                    <a:tc><a:txBody><a:p><a:r><a:t>ARR</a:t></a:r></a:p></a:txBody></a:tc>
                    <a:tc><a:txBody><a:p><a:r><a:t>$4.2M</a:t></a:r></a:p></a:txBody></a:tc>
                  </a:tr>
                </a:tbl>
              </a:graphicData>
            </a:graphic>
          </p:graphicFrame>
        </p:spTree>
      </p:cSld>
      <p:timing/>
    </p:sld>`

  const slide1Rels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/pixel.png"/>
      <Relationship Id="rIdNotes1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      <Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://evil.example/track.png" TargetMode="External"/>
    </Relationships>`

  const notesSlide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld>
        <p:spTree>
          <p:sp>
            <p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Emphasize enterprise retention.</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody>
          </p:sp>
        </p:spTree>
      </p:cSld>
    </p:notes>`

  const slide2Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld>
        <p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Title 2"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Roadmap 2027</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="3" name="Body 2"/><p:nvPr/></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Launch offline worker pipeline.</a:t></a:r></a:p></p:txBody>
          </p:sp>
        </p:spTree>
      </p:cSld>
    </p:sld>`

  return buildZipArchive([
    ['ppt/presentation.xml', presentationXml],
    ['ppt/_rels/presentation.xml.rels', presentationRels],
    ['ppt/slides/slide1.xml', slide1Xml],
    ['ppt/slides/_rels/slide1.xml.rels', slide1Rels],
    ['ppt/notesSlides/notesSlide1.xml', notesSlide1Xml],
    ['ppt/media/pixel.png', MINIMAL_PNG_BYTES],
    ['ppt/slides/slide2.xml', slide2Xml]
  ])
}

class MockSlidesWorker {
  terminated = false
  postedRequests: SlidesWorkerRequest[] = []
  transferredBuffers: ArrayBuffer[] = []
  protected readonly listeners = new Map<string, Set<(event: unknown) => void>>()
  private readonly autoRespond: boolean

  constructor(options: { readonly autoRespond?: boolean } = {}) {
    this.autoRespond = options.autoRespond ?? true
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  postMessage(message: SlidesWorkerRequest, transfer?: Transferable[]): void {
    this.postedRequests.push(message)
    if (transfer) {
      for (const item of transfer) {
        if (item instanceof ArrayBuffer) {
          this.transferredBuffers.push(item)
        }
      }
    }
    if (!this.autoRespond) {
      return
    }
    const handler = createSlidesWorkerHandler((response: SlidesWorkerResponse) => {
      if (this.terminated) return
      for (const fn of this.listeners.get('message') ?? []) {
        fn({ data: response })
      }
    })
    void handler(message)
  }

  terminate(): void {
    this.terminated = true
  }
}

describe('parsePptx and createSlidesWorkerHandler', () => {
  it('parses slides, text boxes, tables, embedded images, speaker notes, and unsupported notices', async () => {
    const pptx = await createSamplePptx()
    const deck = await parsePptx(pptx)

    expect(deck.slides).toHaveLength(2)
    expect(deck.slideWidthPx).toBe(960)
    expect(deck.slideHeightPx).toBe(540)

    const s1 = deck.slides[0]
    expect(s1?.title).toBe('Quarterly Review')
    expect(s1?.textBoxes).toHaveLength(2)
    expect(s1?.textBoxes[0]?.kind).toBe('title')
    expect(s1?.textBoxes[1]?.paragraphs[0]?.bullet).toBe(true)
    expect(s1?.tables).toHaveLength(1)
    expect(s1?.tables[0]?.rows[1]?.[1]?.text).toBe('$4.2M')
    expect(s1?.images).toHaveLength(1)
    expect(s1?.images[0]?.mimeType).toBe('image/png')
    expect(s1?.images[0]?.alt).toBe('Revenue snapshot')
    expect(s1?.images[0]?.bytes.byteLength).toBe(MINIMAL_PNG_BYTES.byteLength)
    expect(s1?.notes).toBe('Emphasize enterprise retention.')
    expect(s1?.unsupportedElements).toEqual(['Animations'])

    const s2 = deck.slides[1]
    expect(s2?.title).toBe('Roadmap 2027')
    expect(s2?.plainText).toContain('offline worker pipeline')
  })

  it('rejects ZIP bombs exceeding maxUncompressedBytes, maxCompressionRatio, and maxEntryCount', async () => {
    const repetitiveSlide = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>${'A'.repeat(60_000)}</p:spTree></p:cSld></p:sld>`
    const bombPptx = await buildZipArchive([['ppt/slides/slide1.xml', repetitiveSlide]])

    await expect(parsePptx(bombPptx, { maxUncompressedBytes: 4_096 })).rejects.toThrowError(
      SlidesParseError
    )
    await expect(parsePptx(bombPptx, { maxCompressionRatio: 20 })).rejects.toThrowError(
      /compression ratio/i
    )
    await expect(parsePptx(bombPptx, { maxEntryCount: 0 })).rejects.toThrowError(/entry count/i)
  })

  it('rejects Zip-Slip traversal, absolute paths, drive letters, UNC paths, NUL bytes, and XML DOCTYPE/ENTITY', async () => {
    const zipSlip = await buildZipArchive([['../escape.xml', '<a/>']])
    await expect(parsePptx(zipSlip)).rejects.toMatchObject({
      name: 'SlidesParseError',
      code: 'ZIP_SLIP'
    })

    const absPath = await buildZipArchive([['/etc/passwd', 'root:x']])
    await expect(parsePptx(absPath)).rejects.toMatchObject({
      name: 'SlidesParseError',
      code: 'ZIP_SLIP'
    })

    const drivePath = await buildZipArchive([['C:\\Windows\\evil.xml', '<a/>']])
    await expect(parsePptx(drivePath)).rejects.toMatchObject({
      name: 'SlidesParseError',
      code: 'ZIP_SLIP'
    })

    const uncPath = await buildZipArchive([['\\\\server\\share\\x.xml', '<a/>']])
    await expect(parsePptx(uncPath)).rejects.toMatchObject({
      name: 'SlidesParseError',
      code: 'ZIP_SLIP'
    })

    expect(() => validateZipEntryPath('ppt/slides/slide1\0.xml')).toThrowError(SlidesParseError)

    const doctypePptx = await buildZipArchive([
      ['ppt/slides/slide1.xml', '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x "boom">]><p:sld/>']
    ])
    await expect(parsePptx(doctypePptx)).rejects.toThrowError(XmlParseError)
  })

  it('processes valid and invalid requests through createSlidesWorkerHandler', async () => {
    const pptx = await createSamplePptx()
    const responses: SlidesWorkerResponse[] = []
    const handle = createSlidesWorkerHandler((msg) => {
      responses.push(msg)
    })

    await handle({ id: 7, type: 'parse', buffer: pptx.slice().buffer })
    expect(responses[0]?.type).toBe('result')
    if (responses[0]?.type === 'result') {
      expect(responses[0].id).toBe(7)
      expect(responses[0].deck.slides).toHaveLength(2)
    }

    await handle({ id: 8, type: 'parse', buffer: new ArrayBuffer(0) })
    expect(responses[1]).toMatchObject({ id: 8, type: 'error' })
  })
})

describe('SlidesViewer and slidesViewerPlugin', () => {
  it('renders via injected Worker without neutering caller ArrayBuffer and terminates Worker on rapid switch/unmount', async () => {
    const pptx = await createSamplePptx()
    const callerBuffer = pptx.slice().buffer
    const originalByteLength = callerBuffer.byteLength

    const createdWorkers: MockSlidesWorker[] = []
    const workerFactory = () => {
      const worker = new MockSlidesWorker({ autoRespond: true })
      createdWorkers.push(worker)
      // Why: Test double implements the Worker message/terminate surface consumed by SlidesViewer.
      return worker as unknown as Worker
    }

    const createdUrls: string[] = []
    const revokedUrls: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:kumi-slide-${createdUrls.length + 1}`
      createdUrls.push(url)
      return url
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url)
    })

    const rootRef = createRef<HTMLDivElement>()
    const { container, unmount } = render(
      <SlidesViewer
        ref={rootRef}
        data-testid="slides-root"
        source={{ kind: 'bytes', bytes: callerBuffer }}
        name="deck.pptx"
        workerSrc={workerFactory}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('slides-root').getAttribute('data-viewer-status')).toBe('ready')
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })

    // Standalone root has data-kumi-scope without KumiProvider and forwards ref + rest props.
    expect(rootRef.current).toBe(screen.getByTestId('slides-root'))
    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(true)

    // Caller ArrayBuffer must remain intact and distinct from the transferred buffer copy.
    expect(callerBuffer.byteLength).toBe(originalByteLength)
    expect(createdWorkers[0]?.transferredBuffers[0]).not.toBe(callerBuffer)
    expect(createdWorkers[0]?.terminated).toBe(true)

    // Embedded image, table, unsupported notice, minimal left-edge rail trigger, and zero bottom footer bar.
    const img = container.querySelector('img.kumi-slides-image')
    expect(img?.getAttribute('src')).toBe('blob:kumi-slide-1')
    expect(screen.getByText('$4.2M')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('Animations')
    expect(container.querySelector('.kumi-slides-footer')).toBeNull()
    expect(screen.queryByText(/Slides \d+ \/ \d+/)).toBeNull()
    const railTrigger = await screen.findByRole('button', {
      name: 'Show navigation sidebar: Pages'
    })
    fireEvent.click(railTrigger)
    expect(await screen.findByRole('navigation', { name: 'Slides' })).toBeTruthy()

    // Toggle floating speaker notes drawer via toolbar action and dismiss via Escape
    fireEvent.click(screen.getByRole('button', { name: 'Show speaker notes' }))
    expect(screen.getByText('Emphasize enterprise retention.')).toBeTruthy()
    const slidesSurface = container.querySelector('[data-slot="slides-viewer"]')
    expect(slidesSurface).not.toBeNull()
    if (slidesSurface) fireEvent.keyDown(slidesSurface, { key: 'Escape' })
    expect(screen.queryByText('Emphasize enterprise retention.')).toBeNull()

    // Keyboard ArrowRight navigates to slide 2 and ArrowLeft navigates back to slide 1
    if (slidesSurface) fireEvent.keyDown(slidesSurface, { key: 'ArrowRight' })
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()

    if (slidesSurface) fireEvent.keyDown(slidesSurface, { key: 'ArrowLeft' })
    expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()

    // Mouse wheel down advances slide 1 -> slide 2, wheel up returns slide 2 -> slide 1
    const stageViewport = container.querySelector('[data-slot="slides-stage-wrap"]')
    expect(stageViewport).not.toBeNull()
    const nowSpy = vi.spyOn(Date, 'now')
    nowSpy.mockReturnValue(1000)
    if (stageViewport) fireEvent.wheel(stageViewport, { deltaY: 60 })
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()

    nowSpy.mockReturnValue(1500)
    if (stageViewport) fireEvent.wheel(stageViewport, { deltaY: -60 })
    expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()

    // Thumbnail click jumps to slide 2
    fireEvent.click(screen.getByRole('button', { name: 'Roadmap 2027' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()

    // Grid view displays all slides and clicking slide 1 returns to single-slide view.
    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }))
    expect(screen.getByRole('region', { name: 'Slide grid overview' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Slide 1: Quarterly Review' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()

    // Cinema fullscreen presentation overlay: click anywhere advances slide, HUD buttons work, Escape exits.
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const presentationDialog = await screen.findByRole('dialog')
    expect(presentationDialog.getAttribute('data-slot')).toBe('slides-presentation-overlay')
    fireEvent.click(presentationDialog)
    await waitFor(() => {
      expect(presentationDialog.textContent).toContain('Roadmap 2027')
      expect(presentationDialog.textContent).toContain('2 / 2')
    })

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    unmount()
    expect(revokedUrls).toEqual(createdUrls)
  })

  it('immediately calls worker.terminate() on rapid source switch and unmount while Worker is in flight', async () => {
    const pptx = await createSamplePptx()
    const hungWorkers: MockSlidesWorker[] = []
    const pendingWorkerFactory = () => {
      const worker = new MockSlidesWorker({ autoRespond: false })
      hungWorkers.push(worker)
      // Why: Test double simulates an in-flight Worker that never resolves before cancellation.
      return worker as unknown as Worker
    }

    const { rerender, unmount } = render(
      <SlidesViewer
        source={{ kind: 'bytes', bytes: pptx }}
        name="first.pptx"
        workerSrc={pendingWorkerFactory}
      />
    )

    await waitFor(() => {
      expect(hungWorkers).toHaveLength(1)
    })
    expect(hungWorkers[0]?.terminated).toBe(false)

    // Rapid source switch must terminate the first worker immediately.
    rerender(
      <SlidesViewer
        source={{ kind: 'bytes', bytes: pptx.slice() }}
        name="second.pptx"
        workerSrc={pendingWorkerFactory}
      />
    )

    await waitFor(() => {
      expect(hungWorkers).toHaveLength(2)
    })
    expect(hungWorkers[0]?.terminated).toBe(true)
    expect(hungWorkers[1]?.terminated).toBe(false)

    // Unmount must terminate the second in-flight worker immediately.
    unmount()
    expect(hungWorkers[1]?.terminated).toBe(true)
  })

  it('integrates with FileViewer via slidesViewerPlugin() and supports cross-slide Find', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-plugin')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const registry = createViewerRegistry().use(slidesViewerPlugin())
    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'q4.pptx',
          source: { kind: 'bytes', bytes: pptx }
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })

    // Open Find bar and search text on slide 2 -> clicking Next jumps to slide 2.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByPlaceholderText('Find...')
    fireEvent.change(findInput, { target: { value: 'worker pipeline' } })

    expect(screen.getByText('1 / 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()
  })

  it('parses and renders spatial EMU slide geometry, background fills, decorations, and run typography', async () => {
    const spatialSlideXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:bg><p:bgPr><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></p:bgPr></p:bg>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Bar"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="609600" y="952500"/><a:ext cx="914400" cy="76200"/></a:xfrm>
                <a:prstGeom prst="rect"/>
                <a:solidFill><a:srgbClr val="38BDF8"/></a:solidFill>
              </p:spPr>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="3" name="Hero"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="609600" y="1333500"/><a:ext cx="6858000" cy="1143000"/></a:xfrm>
                <a:prstGeom prst="roundRect"/>
                <a:solidFill><a:srgbClr val="1E293B"/></a:solidFill>
                <a:ln><a:solidFill><a:srgbClr val="334155"/></a:solidFill></a:ln>
              </p:spPr>
              <p:txBody>
                <a:p>
                  <a:pPr algn="ctr"/>
                  <a:r>
                    <a:rPr sz="3600" b="1"><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></a:rPr>
                    <a:t>Spatial Hero Slide</a:t>
                  </a:r>
                </a:p>
              </p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sld>`

    const spatialPptx = await buildZipArchive([['ppt/slides/slide1.xml', spatialSlideXml]])
    const parsed = await parsePptx(spatialPptx)
    const slide = parsed.slides[0]
    expect(slide?.backgroundColor).toBe('#0F172A')
    expect(slide?.decorations).toHaveLength(1)
    expect(slide?.decorations?.[0]?.fill).toBe('#38BDF8')
    expect(slide?.textBoxes[0]?.bounds).toEqual({ x: 64, y: 140, width: 720, height: 120 })
    expect(slide?.textBoxes[0]?.fill).toBe('#1E293B')
    expect(slide?.textBoxes[0]?.stroke).toBe('#334155')
    expect(slide?.textBoxes[0]?.radiusPx).toBe(10)
    expect(slide?.textBoxes[0]?.paragraphs[0]?.align).toBe('center')
    expect(slide?.textBoxes[0]?.paragraphs[0]?.runs[0]?.color).toBe('#F8FAFC')

    const { container } = render(
      <SlidesViewer source={{ kind: 'bytes', bytes: spatialPptx }} name="spatial.pptx" />
    )
    await waitFor(() => {
      expect(screen.getByText('Spatial Hero Slide')).toBeTruthy()
    })
    expect(
      container.querySelector('[data-slot="slides-canvas"]')?.hasAttribute('data-spatial')
    ).toBe(true)
    const darkSurface = container.querySelector(
      '[data-slot="slides-spatial-surface"]'
    ) as HTMLElement | null
    expect(darkSurface?.style.color).toBe('rgb(248, 250, 252)')
  })

  it('sets dark ink on default white spatial slides, preserves images/tables/bullets/unbounded boxes/notices, enforces LTR, and passes unstyled to PortalAdapter (P0-5 & P1-4)', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-spatial-img')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const mixedSpatialXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="381000" y="285750"/><a:ext cx="6858000" cy="762000"/></a:xfrm>
              </p:spPr>
              <p:txBody>
                <a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>Spatial Bullet Title</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="3" name="FallbackNotes"/><p:nvPr/></p:nvSpPr>
              <p:txBody>
                <a:p><a:r><a:t>Unbounded fallback copy</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
            <p:pic>
              <p:nvPicPr><p:cNvPr id="4" name="Logo" descr="Spatial diagram"/></p:nvPicPr>
              <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
              <p:spPr>
                <a:xfrm><a:off x="381000" y="1333500"/><a:ext cx="1905000" cy="1143000"/></a:xfrm>
              </p:spPr>
            </p:pic>
            <p:graphicFrame>
              <a:graphic>
                <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
                  <a:tbl>
                    <a:tr><a:tc><a:txBody><a:p><a:r><a:t>SpatialTableVal</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
                  </a:tbl>
                </a:graphicData>
              </a:graphic>
            </p:graphicFrame>
          </p:spTree>
        </p:cSld>
        <p:timing/>
      </p:sld>`

    const slideRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/pixel.png"/>
      </Relationships>`

    const pptx = await buildZipArchive([
      ['ppt/slides/slide1.xml', mixedSpatialXml],
      ['ppt/slides/_rels/slide1.xml.rels', slideRels],
      ['ppt/media/pixel.png', MINIMAL_PNG_BYTES]
    ])

    const { container } = render(
      <div dir="rtl" data-theme="dark">
        <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="mixed.pptx" unstyled />
      </div>
    )

    await waitFor(() => {
      expect(screen.getByText('Spatial Bullet Title')).toBeTruthy()
    })

    // Dark Mode legibility: default #FFFFFF slide surface enforces dark ink (#181a1f).
    const surface = container.querySelector(
      '[data-slot="slides-spatial-surface"]'
    ) as HTMLElement | null
    expect(surface?.style.backgroundColor).toBe('rgb(255, 255, 255)')
    expect(surface?.style.color).toBe('rgb(24, 26, 31)')

    // RTL protection: canvas and spatial viewport stay dir="ltr".
    expect(container.querySelector('[data-slot="slides-canvas"]')?.getAttribute('dir')).toBe('ltr')
    expect(
      container.querySelector('[data-slot="slides-spatial-viewport"]')?.getAttribute('dir')
    ).toBe('ltr')

    // Zero silent data loss: bullets, bounded image, unbounded text box, table, and unsupported notice all render!
    expect(container.querySelector('p[data-bullet]')).not.toBeNull()
    expect(screen.getByAltText('Spatial diagram').getAttribute('src')).toBe('blob:kumi-spatial-img')
    expect(screen.getByText('Unbounded fallback copy')).toBeTruthy()
    expect(screen.getByText('SpatialTableVal')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('Animations')

    // Presentation overlay forwards unstyled to PortalAdapter (no .kumi-portal-root wrapper).
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.parentElement?.classList.contains('kumi-portal-root')).toBe(false)
    expect(dialog.hasAttribute('data-kumi-scope')).toBe(false)
  })

  it('stabilizes workerSrc/onSlideChange/defaultSlide across re-renders and caps slide count in parsePptx (P1-4 & P2)', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-stable')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const createdWorkers: MockSlidesWorker[] = []
    const source = { kind: 'bytes' as const, bytes: pptx }

    const { rerender } = render(
      <SlidesViewer
        source={source}
        name="stable.pptx"
        workerSrc={() => {
          const worker = new MockSlidesWorker({ autoRespond: true })
          createdWorkers.push(worker)
          // Why: Test double satisfying Worker surface for stabilization test.
          return worker as unknown as Worker
        }}
        defaultSlide={1}
        onSlideChange={() => {}}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })
    expect(createdWorkers).toHaveLength(1)

    rerender(
      <SlidesViewer
        source={source}
        name="stable.pptx"
        workerSrc={() => {
          const worker = new MockSlidesWorker({ autoRespond: true })
          createdWorkers.push(worker)
          // Why: New inline factory reference simulating parent re-render.
          return worker as unknown as Worker
        }}
        defaultSlide={2}
        onSlideChange={() => {}}
      />
    )
    expect(createdWorkers).toHaveLength(1)

    // Repeated rId amplification exceeding maxSlideCount throws SlidesParseError('MAX_SLIDES_EXCEEDED').
    const repeatedIds = Array.from(
      { length: 6 },
      (_, idx) => `<p:sldId id="${256 + idx}" r:id="rId1"/>`
    ).join('')
    const amplifiedPptx = await buildZipArchive([
      [
        'ppt/presentation.xml',
        `<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${repeatedIds}</p:sldIdLst></p:presentation>`
      ],
      [
        'ppt/_rels/presentation.xml.rels',
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`
      ],
      ['ppt/slides/slide1.xml', '<p:sld><p:cSld><p:spTree/></p:cSld></p:sld>']
    ])
    await expect(parsePptx(amplifiedPptx, { maxSlideCount: 5 })).rejects.toMatchObject({
      name: 'SlidesParseError',
      code: 'MAX_SLIDES_EXCEEDED'
    })
  })

  it('inherits slideLayout -> slideMaster background blipFill and decorative logo, skips placeholder prompts, inherits placeholder bounds, and respects showMasterSp="0"', async () => {
    const bgJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
    const createdUrls: string[] = []
    const revokedUrls: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:kumi-master-${createdUrls.length + 1}`
      createdUrls.push(url)
      return url
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url)
    })

    const presentationXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst>
          <p:sldId id="256" r:id="rId1"/>
          <p:sldId id="257" r:id="rId2"/>
          <p:sldId id="258" r:id="rId3"/>
        </p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`

    const presentationRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
        <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/>
      </Relationships>`

    const theme1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Custom">
        <a:themeElements>
          <a:clrScheme name="Custom">
            <a:dk1><a:sysClr val="windowText" lastClr="111827"/></a:dk1>
            <a:lt1><a:sysClr val="window" lastClr="F9FAFB"/></a:lt1>
            <a:dk2><a:srgbClr val="1F2937"/></a:dk2>
            <a:lt2><a:srgbClr val="E5E7EB"/></a:lt2>
            <a:accent1><a:srgbClr val="2563EB"/></a:accent1>
            <a:accent2><a:srgbClr val="DC2626"/></a:accent2>
            <a:accent3><a:srgbClr val="16A34A"/></a:accent3>
            <a:accent4><a:srgbClr val="D97706"/></a:accent4>
            <a:accent5><a:srgbClr val="7C3AED"/></a:accent5>
            <a:accent6><a:srgbClr val="0891B2"/></a:accent6>
            <a:hlink><a:srgbClr val="2563EB"/></a:hlink>
            <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
          </a:clrScheme>
          <a:fmtScheme name="Custom">
            <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
            <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
            <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
          </a:fmtScheme>
        </a:themeElements>
      </a:theme>`

    const slideMaster1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:cSld>
          <p:bg>
            <p:bgPr>
              <a:blipFill><a:blip r:embed="rIdBg"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>
            </p:bgPr>
          </p:bg>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Master Body"/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="952500" y="1905000"/><a:ext cx="7620000" cy="2857500"/></a:xfrm></p:spPr>
              <p:txBody><a:p><a:r><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody>
            </p:sp>
            <p:pic>
              <p:nvPicPr><p:cNvPr id="3" name="Brand Logo" descr="Company emblem"/><p:nvPr/></p:nvPicPr>
              <p:blipFill><a:blip r:embed="rIdLogo"/></p:blipFill>
              <p:spPr><a:xfrm><a:off x="10477500" y="190500"/><a:ext cx="1333500" cy="381000"/></a:xfrm></p:spPr>
            </p:pic>
          </p:spTree>
        </p:cSld>
        <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
      </p:sldMaster>`

    const slideMaster1Rels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
        <Relationship Id="rIdBg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/master-bg.jpeg"/>
        <Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/>
      </Relationships>`

    const slideLayout1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Title Placeholder"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="571500" y="381000"/><a:ext cx="8572500" cy="952500"/></a:xfrm></p:spPr>
              <p:txBody><a:p><a:r><a:t>单击此处编辑母版标题样式</a:t></a:r></a:p></p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sldLayout>`

    const slideLayout1Rels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
      </Relationships>`

    const slideLayout2Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>
          <p:spTree/>
        </p:cSld>
      </p:sldLayout>`

    const slide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="5" name="Slide Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
              <p:txBody><a:p><a:r><a:t>Inherited Master Slide</a:t></a:r></a:p></p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sld>`

    const slide2Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld showMasterSp="0" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:bg>
            <p:bgPr>
              <a:gradFill>
                <a:gsLst>
                  <a:gs pos="0"><a:srgbClr val="0F172A"/></a:gs>
                  <a:gs pos="100000"><a:schemeClr val="accent1"/></a:gs>
                </a:gsLst>
                <a:lin ang="5400000"/>
              </a:gradFill>
            </p:bgPr>
          </p:bg>
          <p:spTree/>
        </p:cSld>
      </p:sld>`

    const slide3Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree/></p:cSld>
      </p:sld>`

    const linkToLayout1 = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdL1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
      </Relationships>`

    const linkToLayout2 = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdL2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout2.xml"/>
      </Relationships>`

    const pptx = await buildZipArchive([
      ['ppt/presentation.xml', presentationXml],
      ['ppt/_rels/presentation.xml.rels', presentationRels],
      ['ppt/theme/theme1.xml', theme1Xml],
      ['ppt/slideMasters/slideMaster1.xml', slideMaster1Xml],
      ['ppt/slideMasters/_rels/slideMaster1.xml.rels', slideMaster1Rels],
      ['ppt/slideLayouts/slideLayout1.xml', slideLayout1Xml],
      ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', slideLayout1Rels],
      ['ppt/slideLayouts/slideLayout2.xml', slideLayout2Xml],
      ['ppt/slideLayouts/_rels/slideLayout2.xml.rels', slideLayout1Rels],
      ['ppt/media/master-bg.jpeg', bgJpegBytes],
      ['ppt/media/logo.png', MINIMAL_PNG_BYTES],
      ['ppt/slides/slide1.xml', slide1Xml],
      ['ppt/slides/_rels/slide1.xml.rels', linkToLayout1],
      ['ppt/slides/slide2.xml', slide2Xml],
      ['ppt/slides/_rels/slide2.xml.rels', linkToLayout1],
      ['ppt/slides/slide3.xml', slide3Xml],
      ['ppt/slides/_rels/slide3.xml.rels', linkToLayout2]
    ])

    const deck = await parsePptx(pptx)
    expect(deck.slideWidthPx).toBe(1280)
    expect(deck.slideHeightPx).toBe(720)
    expect(deck.slides).toHaveLength(3)

    // Slide 1 inherits master blipFill background + master decorative logo + layout title placeholder bounds, skipping prompt copy.
    const s1 = deck.slides[0]
    expect(s1?.backgroundImage?.name).toBe('master-bg.jpeg')
    expect(s1?.backgroundImage?.mimeType).toBe('image/jpeg')
    expect(s1?.backgroundImage?.mode).toBe('stretch')
    expect(s1?.images).toHaveLength(1)
    expect(s1?.images[0]?.name).toBe('logo.png')
    expect(s1?.images[0]?.bounds).toEqual({ x: 1100, y: 20, width: 140, height: 40 })
    expect(s1?.textBoxes).toHaveLength(1)
    expect(s1?.textBoxes[0]?.bounds).toEqual({ x: 60, y: 40, width: 900, height: 100 })
    expect(s1?.plainText).not.toContain('Click to edit')
    expect(s1?.plainText).not.toContain('单击此处编辑母版')

    // Slide 2 suppresses master decorative logo via showMasterSp="0" and overrides background with gradient.
    const s2 = deck.slides[1]
    expect(s2?.images).toHaveLength(0)
    expect(s2?.backgroundImage).toBeUndefined()
    expect(s2?.backgroundGradient).toBe('linear-gradient(180deg, #0F172A 0%, #2563EB 100%)')

    // Slide 3 resolves layout bgRef idx="1001" schemeClr bg1 -> lt1 (#F9FAFB) and still inherits master logo.
    const s3 = deck.slides[2]
    expect(s3?.backgroundColor).toBe('#F9FAFB')
    expect(s3?.images).toHaveLength(1)

    // Worker handler transfers unique ArrayBuffers (background JPEG + logo PNG = 2, even though logo is shared by slides 1 & 3).
    let capturedTransfer: ArrayBuffer[] | undefined
    const handle = createSlidesWorkerHandler((_msg, transfer) => {
      capturedTransfer = transfer
    })
    await handle({ id: 42, type: 'parse', buffer: pptx.slice().buffer })
    expect(capturedTransfer).toHaveLength(2)

    // SlidesViewer renders the master background image and master logo cleanly and revokes deduplicated Blob URLs on unmount.
    const { container, unmount } = render(
      <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="master.pptx" />
    )
    await waitFor(() => {
      expect(screen.getByText('Inherited Master Slide')).toBeTruthy()
    })
    const bgImg = container.querySelector('img[data-slot="slides-bg-image"]')
    expect(bgImg).not.toBeNull()
    expect(bgImg?.getAttribute('src')).toBe('blob:kumi-master-1')
    const logoImg = screen.getByAltText('Company emblem')
    expect(logoImg.getAttribute('src')).toBe('blob:kumi-master-2')

    unmount()
    expect(revokedUrls).toEqual(createdUrls)
  })

  it('parses custGeom SVG paths, sysClr/schemeClr/alpha/tint/shade colors, rotation/flip, and renders exact SVG paths in SlidesViewer', async () => {
    const themeXml = `<?xml version="1.0" encoding="UTF-8"?>
      <a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:themeElements>
          <a:clrScheme name="T">
            <a:dk1><a:srgbClr val="102030"/></a:dk1>
            <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
            <a:dk2><a:srgbClr val="334155"/></a:dk2>
            <a:lt2><a:srgbClr val="E2E8F0"/></a:lt2>
            <a:accent1><a:srgbClr val="3B82F6"/></a:accent1>
            <a:accent2><a:srgbClr val="EF4444"/></a:accent2>
            <a:accent3><a:srgbClr val="10B981"/></a:accent3>
            <a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
            <a:accent5><a:srgbClr val="8B5CF6"/></a:accent5>
            <a:accent6><a:srgbClr val="06B6D4"/></a:accent6>
            <a:hlink><a:srgbClr val="2563EB"/></a:hlink>
            <a:folHlink><a:srgbClr val="9333EA"/></a:folHlink>
          </a:clrScheme>
        </a:themeElements>
      </a:theme>`

    const slideXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:bg><p:bgPr><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></p:bgPr></p:bg>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="10" name="Red Wave"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm rot="10800000" flipH="1"><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm>
                <a:custGeom>
                  <a:pathLst>
                    <a:path w="200" h="100">
                      <a:moveTo><a:pt x="0" y="0"/></a:moveTo>
                      <a:lnTo><a:pt x="100" y="20"/></a:lnTo>
                      <a:cubicBezTo><a:pt x="120" y="30"/><a:pt x="160" y="70"/><a:pt x="200" y="100"/></a:cubicBezTo>
                      <a:quadBezTo><a:pt x="100" y="90"/><a:pt x="0" y="100"/></a:quadBezTo>
                      <a:close/>
                    </a:path>
                  </a:pathLst>
                </a:custGeom>
                <a:solidFill><a:srgbClr val="B80000"><a:alpha val="90000"/></a:srgbClr></a:solidFill>
                <a:ln><a:noFill/></a:ln>
              </p:spPr>
              <p:style>
                <a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef>
              </p:style>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="11" name="White SVG Icon"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="2857500" y="952500"/><a:ext cx="952500" cy="952500"/></a:xfrm>
                <a:custGeom>
                  <a:pathLst>
                    <a:path w="100" h="100">
                      <a:moveTo><a:pt x="100" y="50"/></a:moveTo>
                      <a:arcTo wR="50" hR="50" stAng="0" swAng="10800000"/>
                      <a:close/>
                    </a:path>
                  </a:pathLst>
                </a:custGeom>
                <a:solidFill><a:sysClr val="window" lastClr="FFFFFF"/></a:solidFill>
                <a:ln w="19050"><a:solidFill><a:prstClr val="gold"/></a:solidFill></a:ln>
              </p:spPr>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="12" name="Scheme Label"/><p:nvPr/></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="476250" y="2857500"/><a:ext cx="3810000" cy="952500"/></a:xfrm></p:spPr>
              <p:txBody>
                <a:bodyPr anchor="ctr"/>
                <a:p>
                  <a:r>
                    <a:rPr sz="2400"><a:schemeClr val="tx1"/></a:rPr>
                    <a:t>Override Color</a:t>
                  </a:r>
                </a:p>
              </p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
        <p:clrMapOvr>
          <a:overrideClrMapping bg1="dk1" tx1="accent1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
        </p:clrMapOvr>
      </p:sld>`

    // Ensure rPr solidFill wraps schemeClr for text run color test as well.
    const validSlideXml = slideXml.replace(
      '<a:rPr sz="2400"><a:schemeClr val="tx1"/></a:rPr>',
      '<a:rPr sz="2400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:rPr>'
    )

    const pptx = await buildZipArchive([
      ['ppt/theme/theme1.xml', themeXml],
      ['ppt/slides/slide1.xml', validSlideXml]
    ])

    const deck = await parsePptx(pptx)
    const slide = deck.slides[0]
    expect(slide?.decorations).toHaveLength(2)

    const redWave = slide?.decorations?.[0]
    expect(redWave?.fill).toBe('rgba(184, 0, 0, 0.9)')
    expect(redWave?.stroke).toBeUndefined()
    expect(redWave?.rotationDeg).toBe(180)
    expect(redWave?.flipH).toBe(true)
    expect(redWave?.customPaths).toEqual([
      {
        d: 'M0 0 L100 20 C120 30 160 70 200 100 Q100 90 0 100 Z',
        width: 200,
        height: 100
      }
    ])

    const whiteIcon = slide?.decorations?.[1]
    expect(whiteIcon?.fill).toBe('#FFFFFF')
    expect(whiteIcon?.stroke).toBe('#FFD700')
    expect(whiteIcon?.strokeWidthPx).toBe(2)
    expect(whiteIcon?.customPaths?.[0]?.d).toContain('A50 50 0 0 1 0 50')

    // clrMapOvr remapped tx1 -> accent1 (#3B82F6)
    expect(slide?.textBoxes[0]?.verticalAlign).toBe('middle')
    expect(slide?.textBoxes[0]?.paragraphs[0]?.runs[0]?.color).toBe('#3B82F6')

    const { container } = render(
      <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="vectors.pptx" />
    )
    await waitFor(() => {
      expect(screen.getByText('Override Color')).toBeTruthy()
    })

    const customShapes = container.querySelectorAll('[data-slot="slides-custom-shape"]')
    expect(customShapes).toHaveLength(2)
    expect((customShapes[0] as HTMLElement).style.transform).toBe('rotate(180deg) scaleX(-1)')
    const svgPaths = container.querySelectorAll('[data-slot="slides-custom-shape"] svg path')
    expect(svgPaths).toHaveLength(2)
    expect(svgPaths[0]?.getAttribute('fill')).toBe('rgba(184, 0, 0, 0.9)')
    expect(svgPaths[0]?.getAttribute('d')).toBe(
      'M0 0 L100 20 C120 30 160 70 200 100 Q100 90 0 100 Z'
    )
    expect(svgPaths[1]?.getAttribute('fill')).toBe('#FFFFFF')
    expect(svgPaths[1]?.getAttribute('stroke')).toBe('#FFD700')
  })

  it('recursively transforms nested grpSp child coordinates for pictures and shapes and unwraps mc:AlternateContent Fallback', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-grp-img')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const slideXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
        <p:cSld>
          <p:spTree>
            <p:grpSp>
              <p:nvGrpSpPr><p:cNvPr id="20" name="Outer Group"/><p:nvPr/></p:nvGrpSpPr>
              <p:grpSpPr>
                <a:xfrm>
                  <a:off x="952500" y="952500"/>
                  <a:ext cx="3810000" cy="1905000"/>
                  <a:chOff x="0" y="0"/>
                  <a:chExt cx="1905000" cy="952500"/>
                </a:xfrm>
              </p:grpSpPr>
              <p:pic>
                <p:nvPicPr><p:cNvPr id="21" name="Grouped Photo" descr="Scaled photo"/><p:nvPr/></p:nvPicPr>
                <p:blipFill><a:blip r:embed="rIdPic1"/></p:blipFill>
                <p:spPr>
                  <a:xfrm><a:off x="95250" y="190500"/><a:ext cx="476250" cy="285750"/></a:xfrm>
                </p:spPr>
              </p:pic>
              <p:grpSp>
                <p:nvGrpSpPr><p:cNvPr id="22" name="Inner Group"/><p:nvPr/></p:nvGrpSpPr>
                <p:grpSpPr>
                  <a:xfrm>
                    <a:off x="476250" y="95250"/>
                    <a:ext cx="952500" cy="476250"/>
                    <a:chOff x="476250" y="95250"/>
                    <a:chExt cx="952500" cy="476250"/>
                  </a:xfrm>
                </p:grpSpPr>
                <p:sp>
                  <p:nvSpPr><p:cNvPr id="23" name="Grouped Label"/><p:nvPr/></p:nvSpPr>
                  <p:spPr>
                    <a:xfrm><a:off x="571500" y="190500"/><a:ext cx="762000" cy="285750"/></a:xfrm>
                  </p:spPr>
                  <p:txBody><a:p><a:r><a:t>THANK YOU</a:t></a:r></a:p></p:txBody>
                </p:sp>
              </p:grpSp>
            </p:grpSp>
            <mc:AlternateContent>
              <mc:Choice Requires="p14">
                <p:sp>
                  <p:nvSpPr><p:cNvPr id="30" name="Unsupported Choice"/><p:nvPr/></p:nvSpPr>
                  <p:txBody><a:p><a:r><a:t>Should not appear</a:t></a:r></a:p></p:txBody>
                </p:sp>
              </mc:Choice>
              <mc:Fallback>
                <p:sp>
                  <p:nvSpPr><p:cNvPr id="31" name="Fallback Box"/><p:nvPr/></p:nvSpPr>
                  <p:spPr><a:xfrm><a:off x="95250" y="4762500"/><a:ext cx="1905000" cy="476250"/></a:xfrm></p:spPr>
                  <p:txBody><a:p><a:r><a:t>Fallback Copy</a:t></a:r></a:p></p:txBody>
                </p:sp>
              </mc:Fallback>
            </mc:AlternateContent>
          </p:spTree>
        </p:cSld>
      </p:sld>`

    const slideRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdPic1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/group.png"/>
      </Relationships>`

    const pptx = await buildZipArchive([
      ['ppt/slides/slide1.xml', slideXml],
      ['ppt/slides/_rels/slide1.xml.rels', slideRels],
      ['ppt/media/group.png', MINIMAL_PNG_BYTES]
    ])

    const deck = await parsePptx(pptx)
    const slide = deck.slides[0]

    // Outer group maps [0..200, 0..100] -> [100..500, 100..300] (2x scale + (100,100) offset)
    expect(slide?.images).toHaveLength(1)
    expect(slide?.images[0]?.bounds).toEqual({ x: 120, y: 140, width: 100, height: 60 })

    // Inner group passes through to outer 2x scale: (60,20,80,30) -> (100+120, 100+40, 160, 60) = (220,140,160,60)
    expect(slide?.textBoxes).toHaveLength(2)
    expect(slide?.textBoxes[0]?.paragraphs[0]?.text).toBe('THANK YOU')
    expect(slide?.textBoxes[0]?.bounds).toEqual({ x: 220, y: 140, width: 160, height: 60 })

    // AlternateContent prefers Fallback over unsupported Requires="p14" Choice
    expect(slide?.textBoxes[1]?.paragraphs[0]?.text).toBe('Fallback Copy')
    expect(slide?.plainText).not.toContain('Should not appear')

    render(<SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="groups.pptx" />)
    await waitFor(() => {
      expect(screen.getByText('THANK YOU')).toBeTruthy()
      expect(screen.getByText('Fallback Copy')).toBeTruthy()
    })
    const groupedImg = screen.getByAltText('Scaled photo') as HTMLImageElement
    expect(groupedImg.style.left).toBe('120px')
    expect(groupedImg.style.top).toBe('140px')
    expect(groupedImg.style.width).toBe('100px')
    expect(groupedImg.style.height).toBe('60px')
  })

  it('keeps Fit page at 100%, marks active Find hit and opens notes, applies gradient/fallback contrast, supports RTL arrows, blocks unsafe workerSrc, and traps overlay wheel scroll', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-audit')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    // 1. Fit page keeps zoom at 100% (preserving wheel navigation), active Find hit auto-opens speaker notes with data-active mark, and fallback slide enforces dark ink on white paper in dark mode.
    const { container, unmount } = render(
      <div data-theme="dark">
        <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="audit.pptx" defaultZoom={1.5} />
      </div>
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })

    // Non-spatial fallback slide pins white canvas and dark ink even under data-theme="dark".
    const fallbackCanvas = container.querySelector('[data-slot="slides-canvas"]')
    expect(fallbackCanvas instanceof HTMLElement).toBe(true)
    if (fallbackCanvas instanceof HTMLElement) {
      expect(fallbackCanvas.style.backgroundColor).toBe('rgb(255, 255, 255)')
      expect(fallbackCanvas.style.color).toBe('rgb(24, 26, 31)')
    }

    // Fit page resets zoom from 150% -> 100% instead of pushing zoom > 1.02.
    expect(screen.getByRole('button', { name: 'Zoom (150%)' }).textContent).toBe('150%')
    fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Zoom (100%)' }).textContent).toBe('100%')
    })

    // Wheel navigation works immediately after Fit page.
    const stageWrap = container.querySelector('[data-slot="slides-stage-wrap"]')
    expect(stageWrap).not.toBeNull()
    const nowSpy = vi.spyOn(Date, 'now')
    nowSpy.mockReturnValue(5_000)
    if (stageWrap) {
      fireEvent.wheel(stageWrap, { deltaY: 60 })
    }
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()

    // Searching text in slide 1 speaker notes jumps back to slide 1, auto-opens notes drawer, and sets data-active on <mark>.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'retention' } })
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
      const notesMark = container.querySelector('[data-slot="slides-notes"] mark[data-active]')
      expect(notesMark?.textContent).toBe('retention')
    })

    // Fullscreen presentation overlay prevents background wheel scroll even on sub-threshold deltas.
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const overlay = await screen.findByRole('dialog')
    const smallWheelEvent = new WheelEvent('wheel', { deltaY: 4, cancelable: true })
    overlay.dispatchEvent(smallWheelEvent)
    expect(smallWheelEvent.defaultPrevented).toBe(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    unmount()

    // 2. RTL ArrowLeft advances to slide 2 and ArrowRight returns to slide 1.
    const rtlView = render(
      <KumiProvider dir="rtl">
        <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="rtl.pptx" />
      </KumiProvider>
    )
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })
    const rtlSurface = rtlView.container.querySelector('[data-slot="slides-viewer"]')
    expect(rtlSurface).not.toBeNull()
    if (rtlSurface) {
      fireEvent.keyDown(rtlSurface, { key: 'ArrowLeft' })
    }
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()
    if (rtlSurface) {
      fireEvent.keyDown(rtlSurface, { key: 'ArrowRight' })
    }
    expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    rtlView.unmount()

    // 3. Spatial textBox with dark fillGradient derives light contrast ink (#f8fafc).
    const gradSlideXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="GradBox"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="381000" y="381000"/><a:ext cx="3810000" cy="1143000"/></a:xfrm>
                <a:gradFill>
                  <a:gsLst>
                    <a:gs pos="0"><a:srgbClr val="0F172A"/></a:gs>
                    <a:gs pos="100000"><a:srgbClr val="1E293B"/></a:gs>
                  </a:gsLst>
                  <a:lin ang="5400000"/>
                </a:gradFill>
              </p:spPr>
              <p:txBody><a:p><a:r><a:t>Gradient Label</a:t></a:r></a:p></p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sld>`
    const gradPptx = await buildZipArchive([['ppt/slides/slide1.xml', gradSlideXml]])
    const gradView = render(
      <SlidesViewer source={{ kind: 'bytes', bytes: gradPptx }} name="grad.pptx" />
    )
    await waitFor(() => {
      expect(screen.getByText('Gradient Label')).toBeTruthy()
    })
    const spatialBox = gradView.container.querySelector('.kumi-slides-spatial-box')
    expect(spatialBox instanceof HTMLElement).toBe(true)
    if (spatialBox instanceof HTMLElement) {
      expect(spatialBox.style.color).toBe('rgb(248, 250, 252)')
    }
    gradView.unmount()

    // 4. Unsafe workerSrc scheme is rejected into error state without instantiating Worker.
    const unsafeView = render(
      <SlidesViewer
        data-testid="slides-unsafe"
        source={{ kind: 'bytes', bytes: pptx }}
        name="unsafe.pptx"
        workerSrc="javascript:alert(1)"
      />
    )
    await waitFor(() => {
      expect(screen.getByTestId('slides-unsafe').getAttribute('data-viewer-status')).toBe('error')
    })
    unsafeView.unmount()
  })

  it('sanitizes React 19 useId() guillemets so SVG url(#...) gradient and pattern IDs stay valid', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-svg-pattern')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const svgDefsSlideXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Gradient Custom Shape"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm>
                <a:custGeom>
                  <a:pathLst>
                    <a:path w="200" h="100">
                      <a:moveTo><a:pt x="0" y="0"/></a:moveTo>
                      <a:lnTo><a:pt x="200" y="0"/></a:lnTo>
                      <a:lnTo><a:pt x="200" y="100"/></a:lnTo>
                      <a:close/>
                    </a:path>
                  </a:pathLst>
                </a:custGeom>
                <a:gradFill>
                  <a:gsLst>
                    <a:gs pos="0"><a:srgbClr val="1D4ED8"/></a:gs>
                    <a:gs pos="100000"><a:srgbClr val="9333EA"/></a:gs>
                  </a:gsLst>
                  <a:lin ang="5400000"/>
                </a:gradFill>
              </p:spPr>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="3" name="Pattern Custom Shape"/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="1905000" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm>
                <a:custGeom>
                  <a:pathLst>
                    <a:path w="100" h="100">
                      <a:moveTo><a:pt x="0" y="0"/></a:moveTo>
                      <a:lnTo><a:pt x="100" y="100"/></a:lnTo>
                      <a:lnTo><a:pt x="0" y="100"/></a:lnTo>
                      <a:close/>
                    </a:path>
                  </a:pathLst>
                </a:custGeom>
                <a:blipFill><a:blip r:embed="rIdPat"/></a:blipFill>
              </p:spPr>
            </p:sp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="4" name="Label"/><p:nvPr/></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="0" y="1905000"/><a:ext cx="3810000" cy="476250"/></a:xfrm></p:spPr>
              <p:txBody><a:p><a:r><a:t>SVG Defs Ready</a:t></a:r></a:p></p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sld>`

    const slideRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdPat" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/pattern.png"/>
      </Relationships>`

    const pptx = await buildZipArchive([
      ['ppt/slides/slide1.xml', svgDefsSlideXml],
      ['ppt/slides/_rels/slide1.xml.rels', slideRels],
      ['ppt/media/pattern.png', MINIMAL_PNG_BYTES]
    ])

    const { container } = render(
      <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="svg-ids.pptx" />
    )

    await waitFor(() => {
      expect(screen.getByText('SVG Defs Ready')).toBeTruthy()
    })

    const linearGrad = container.querySelector(
      '[data-slot="slides-custom-shape"] svg defs linearGradient'
    )
    const patternEl = container.querySelector('[data-slot="slides-custom-shape"] svg defs pattern')
    expect(linearGrad).not.toBeNull()
    expect(patternEl).not.toBeNull()

    const gradId = linearGrad?.getAttribute('id') ?? ''
    const patId = patternEl?.getAttribute('id') ?? ''
    expect(gradId).toMatch(/^kumi-slide-[a-zA-Z0-9_-]+$/)
    expect(patId).toMatch(/^kumi-slide-[a-zA-Z0-9_-]+$/)
    expect(gradId).not.toMatch(/[«»:]/)
    expect(patId).not.toMatch(/[«»:]/)

    const svgPaths = Array.from(
      container.querySelectorAll('[data-slot="slides-custom-shape"] svg path')
    )
    const fills = svgPaths.map((el) => el.getAttribute('fill'))
    expect(fills).toContain(`url(#${gradId})`)
    expect(fills).toContain(`url(#${patId})`)
  })

  it('validates workerSrc() factory return value and rejects malformed or throwing factories', async () => {
    const pptx = await createSamplePptx()
    const badFactories: Array<readonly [string, () => Worker]> = [
      [
        'null',
        // Why: Test double intentionally returning null to verify workerSrc() runtime validation.
        () => null as unknown as Worker
      ],
      [
        'missing-terminate',
        // Why: Test double omitting terminate() to verify workerSrc() runtime validation.
        () => ({ postMessage: vi.fn() }) as unknown as Worker
      ],
      [
        'missing-postMessage',
        // Why: Test double omitting postMessage() to verify workerSrc() runtime validation.
        () => ({ terminate: vi.fn() }) as unknown as Worker
      ],
      [
        'throws',
        () => {
          throw new Error('Factory init failed')
        }
      ]
    ]

    for (const [label, factory] of badFactories) {
      const view = render(
        <SlidesViewer
          data-testid={`slides-bad-worker-${label}`}
          source={{ kind: 'bytes', bytes: pptx }}
          name={`${label}.pptx`}
          workerSrc={factory}
        />
      )
      await waitFor(() => {
        expect(
          screen.getByTestId(`slides-bad-worker-${label}`).getAttribute('data-viewer-status')
        ).toBe('error')
      })
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toMatch(/worker factory/i)
      view.unmount()
    }
  })

  it('wraps raw ZIP parsing and corruption errors in SlidesParseError(INVALID_ARCHIVE) while preserving AbortError', async () => {
    // Non-ZIP garbage bytes wrap into SlidesParseError('INVALID_ARCHIVE').
    const notAZip = new TextEncoder().encode('NOT-A-VALID-ZIP-ARCHIVE-AT-ALL')
    await expect(parsePptx(notAZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof SlidesParseError && err.code === 'INVALID_ARCHIVE'
    )

    // Truncated ZIP bytes also wrap into SlidesParseError('INVALID_ARCHIVE').
    const validPptx = await createSamplePptx()
    const truncated = validPptx.slice(0, Math.floor(validPptx.byteLength / 2))
    await expect(parsePptx(truncated)).rejects.toSatisfy(
      (err: unknown) => err instanceof SlidesParseError && err.code === 'INVALID_ARCHIVE'
    )

    // Pre-aborted signal still rejects with AbortError.
    const controller = new AbortController()
    controller.abort()
    await expect(parsePptx(validPptx, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError'
    })
  })

  it('supports controlled slide and controlled notesOpen with symmetric change callbacks', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-ctrl')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const onSlideChange = vi.fn()
    const onNotesOpenChange = vi.fn()
    const source = { kind: 'bytes' as const, bytes: pptx }

    const { container, rerender } = render(
      <SlidesViewer
        source={source}
        name="controlled.pptx"
        slide={2}
        defaultSlide={1}
        onSlideChange={onSlideChange}
        notesOpen={false}
        defaultNotesOpen
        onNotesOpenChange={onNotesOpenChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()
    })
    // Controlled mode does not echo onSlideChange on initial mount and respects notesOpen={false} over defaultNotesOpen.
    expect(onSlideChange).not.toHaveBeenCalled()
    expect(container.querySelector('[data-slot="slides-notes"]')).toBeNull()

    // Pressing ArrowLeft requests slide 1 without mutating internal state until host updates slide.
    const viewerEl = container.querySelector('[data-slot="slides-viewer"]') as HTMLElement
    fireEvent.keyDown(viewerEl, { key: 'ArrowLeft' })
    expect(onSlideChange).toHaveBeenCalledTimes(1)
    expect(onSlideChange).toHaveBeenLastCalledWith(1, 2)
    expect(screen.getByRole('heading', { level: 2, name: 'Roadmap 2027' })).toBeTruthy()

    // Clicking Show speaker notes calls onNotesOpenChange(true) without opening internally.
    fireEvent.click(screen.getByRole('button', { name: 'Show speaker notes' }))
    expect(onNotesOpenChange).toHaveBeenCalledTimes(1)
    expect(onNotesOpenChange).toHaveBeenLastCalledWith(true)
    expect(container.querySelector('[data-slot="slides-notes"]')).toBeNull()

    // Host updates both controlled props -> slide 1 renders and notes drawer opens without echoing callbacks.
    rerender(
      <SlidesViewer
        source={source}
        name="controlled.pptx"
        slide={1}
        defaultSlide={1}
        onSlideChange={onSlideChange}
        notesOpen
        defaultNotesOpen
        onNotesOpenChange={onNotesOpenChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
      expect(screen.getByText('Emphasize enterprise retention.')).toBeTruthy()
    })
    expect(onSlideChange).toHaveBeenCalledTimes(1)
    expect(onNotesOpenChange).toHaveBeenCalledTimes(1)

    // Escape closes notes via onNotesOpenChange(false) when controlled.
    fireEvent.keyDown(viewerEl, { key: 'Escape' })
    expect(onNotesOpenChange).toHaveBeenCalledTimes(2)
    expect(onNotesOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('locks body scroll, manages focus and Escape restoration, and avoids duplicate data-kumi-scope in SlidesPresentationOverlay', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-overlay')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    document.body.style.overflow = 'scroll'
    try {
      const { unmount } = render(
        <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="present.pptx" />
      )

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
      })

      const fullscreenBtn = screen.getByRole('button', { name: 'Fullscreen' })
      fullscreenBtn.focus()
      expect(document.activeElement).toBe(fullscreenBtn)

      fireEvent.click(fullscreenBtn)
      const dialog = await screen.findByRole('dialog')

      // Body scroll is locked while presentation overlay is open.
      expect(document.body.style.overflow).toBe('hidden')
      // Focus moves into the presentation dialog.
      expect(document.activeElement).toBe(dialog)
      // PortalAdapter provides data-kumi-scope; inner dialog does not duplicate it.
      expect(dialog.parentElement?.hasAttribute('data-kumi-scope')).toBe(true)
      expect(dialog.hasAttribute('data-kumi-scope')).toBe(false)

      // Escape exits presentation mode, restores previous body overflow, and restores focus to trigger button.
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      expect(document.body.style.overflow).toBe('scroll')
      expect(document.activeElement).toBe(fullscreenBtn)

      // Unmounting while presentation overlay is open also cleanly restores body overflow.
      fireEvent.click(fullscreenBtn)
      await screen.findByRole('dialog')
      expect(document.body.style.overflow).toBe('hidden')
      unmount()
      expect(document.body.style.overflow).toBe('scroll')
    } finally {
      document.body.style.overflow = ''
    }
  })

  it('wires custom labels overrides across toolbar, rail, grid view, speaker notes, canvas, and presentation overlay', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-i18n')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    render(
      <SlidesViewer
        source={{ kind: 'bytes', bytes: pptx }}
        name="quartal.pptx"
        labels={{
          gridView: 'Rasteransicht',
          singleSlideView: 'Einzelfolienansicht',
          showSpeakerNotes: 'Notizen anzeigen',
          hideSpeakerNotes: 'Notizen ausblenden',
          slides: 'Folien',
          noSlides: 'Keine Folien',
          slideGridOverview: 'Folienübersicht',
          slideLabel: (index, title) => `Folie ${index}: ${title}`,
          speakerNotes: 'Sprechernotizen',
          closeSpeakerNotes: 'Notizen schließen',
          emptySpeakerNotes: 'Keine Notizen für diese Folie.',
          previousPresentationSlide: 'Vorherige Folie',
          nextPresentationSlide: 'Nächste Folie',
          unsupportedElementsNotice: (els) => `Nicht unterstützt: ${els.join(', ')}`,
          fullscreen: 'Präsentieren',
          exitFullscreen: 'Präsentation beenden'
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })

    // Slide article & omitted notice use custom labels.
    expect(screen.getByRole('article', { name: 'Folie 1: Quarterly Review' })).toBeTruthy()
    expect(screen.getByRole('note').textContent).toBe('Nicht unterstützt: Animations')

    // Thumbnail rail title uses custom slides label.
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Folien' }))
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Folien' })).toBeTruthy()
    })

    // Grid view uses custom toolbar button, region label, and slide card labels.
    fireEvent.click(screen.getByRole('button', { name: 'Rasteransicht' }))
    expect(screen.getByRole('region', { name: 'Folienübersicht' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Folie 2: Roadmap 2027' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Einzelfolienansicht' })).toBeTruthy()

    // Select slide 2 from grid, open notes -> shows localized empty notes message and close label.
    fireEvent.click(screen.getByRole('button', { name: 'Folie 2: Roadmap 2027' }))
    fireEvent.click(screen.getByRole('button', { name: 'Notizen anzeigen' }))
    expect(screen.getByRole('region', { name: 'Sprechernotizen' })).toBeTruthy()
    expect(screen.getByText('Keine Notizen für diese Folie.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Notizen schließen' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Notizen ausblenden' })).toBeTruthy()

    // Presentation overlay uses localized prev/next/exit button labels.
    fireEvent.click(screen.getByRole('button', { name: 'Präsentieren' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('button[aria-label="Vorherige Folie"]')).not.toBeNull()
    expect(dialog.querySelector('button[aria-label="Nächste Folie"]')).not.toBeNull()
    expect(dialog.querySelector('button[aria-label="Präsentation beenden"]')).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
  })

  it('sanitizes embedded SVG images (by MIME and sniffed bytes) before creating Blob URLs and skips malformed SVGs (P0-1)', async () => {
    const createdBlobs: Blob[] = []
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      if (obj instanceof Blob) {
        createdBlobs.push(obj)
      }
      return `blob:kumi-slide-svg-${createdBlobs.length}`
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const maliciousSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">',
      '<script>alert(2)</script>',
      '<foreignObject width="80" height="40"><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(3)"/></div></foreignObject>',
      '<image href="https://evil.example/track.png" xlink:href="https://evil.example/track2.png"/>',
      '<use href="https://evil.example/sprite.svg#x"/>',
      '<rect width="20" height="20" fill="#0066cc"/>',
      '</svg>'
    ].join('')
    const rejectedSvg = '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>'

    const presentationXml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        <p:sldSz cx="9144000" cy="5143500"/>
      </p:presentation>`
    const presentationRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      </Relationships>`
    const slide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>SVG Slide</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="3" name="Vector" descr="Vector graphic"/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rIdSvg1"/></p:blipFill>
          </p:pic>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="4" name="Sniffed" descr="Sniffed vector"/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rIdSvg2"/></p:blipFill>
          </p:pic>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="5" name="Blocked" descr="Blocked vector"/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rIdBad"/></p:blipFill>
          </p:pic>
        </p:spTree></p:cSld>
      </p:sld>`
    const slide1Rels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdSvg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart.svg"/>
        <Relationship Id="rIdSvg2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/disguised.bin"/>
        <Relationship Id="rIdBad" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/xxe.svg"/>
      </Relationships>`

    const pptx = await buildZipArchive([
      ['ppt/presentation.xml', presentationXml],
      ['ppt/_rels/presentation.xml.rels', presentationRels],
      ['ppt/slides/slide1.xml', slide1Xml],
      ['ppt/slides/_rels/slide1.xml.rels', slide1Rels],
      ['ppt/media/chart.svg', maliciousSvg],
      ['ppt/media/disguised.bin', maliciousSvg],
      ['ppt/media/xxe.svg', rejectedSvg]
    ])

    render(<SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="svg-deck.pptx" />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'SVG Slide' })).toBeTruthy()
    })

    // Both valid SVGs (explicit .svg + sniffed .bin) are sanitized; the DOCTYPE XXE SVG is skipped entirely.
    expect(createSpy).toHaveBeenCalledTimes(2)
    for (const blob of createdBlobs) {
      expect(blob.type).toBe('image/svg+xml')
      const text = new TextDecoder().decode(await blob.arrayBuffer())
      expect(text.toLowerCase()).not.toContain('<script')
      expect(text.toLowerCase()).not.toContain('onload')
      expect(text.toLowerCase()).not.toContain('<foreignobject')
      expect(text.toLowerCase()).not.toContain('evil.example')
      expect(text).toContain('<rect')
    }
  })

  it('keeps active deck ObjectURLs alive across non-source option changes until replacement deck commits (P1-5)', async () => {
    let urlCounter = 0
    const createdUrls: string[] = []
    const revokedUrls: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      urlCounter += 1
      const url = `blob:kumi-slide-lifecycle-${urlCounter}`
      createdUrls.push(url)
      return url
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url)
    })

    const pptx = await createSamplePptx()
    const source = { kind: 'bytes' as const, bytes: pptx }

    let pendingHandler: (() => Promise<void>) | null = null
    class DeferredSlidesWorker extends MockSlidesWorker {
      override postMessage(message: SlidesWorkerRequest, transfer?: Transferable[]): void {
        this.postedRequests.push(message)
        if (transfer) {
          for (const item of transfer) {
            if (item instanceof ArrayBuffer) {
              this.transferredBuffers.push(item)
            }
          }
        }
        pendingHandler = async () => {
          const handler = createSlidesWorkerHandler((response: SlidesWorkerResponse) => {
            if (this.terminated) return
            for (const fn of this.listeners.get('message') ?? []) {
              fn({ data: response })
            }
          })
          await handler(message)
        }
      }
    }

    const { rerender, unmount } = render(
      <SlidesViewer source={source} name="lifecycle.pptx" maxEntryCount={1000} />
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
    })
    expect(createdUrls).toEqual(['blob:kumi-slide-lifecycle-1'])
    expect(revokedUrls).toEqual([])

    // Change a non-source option (workerSrc + maxEntryCount) with a deferred worker:
    // the currently rendered deck's ObjectURL MUST stay alive while the replacement deck is parsing!
    rerender(
      <SlidesViewer
        source={source}
        name="lifecycle.pptx"
        maxEntryCount={2000}
        // Why: Test double worker matching the minimal Worker surface required by SlidesViewer.
        workerSrc={() => new DeferredSlidesWorker() as unknown as Worker}
      />
    )
    await waitFor(() => {
      expect(pendingHandler).not.toBeNull()
    })
    expect(revokedUrls).toEqual([])
    expect(screen.getByRole('img', { name: 'Revenue snapshot' }).getAttribute('src')).toBe(
      'blob:kumi-slide-lifecycle-1'
    )

    // Complete replacement parse -> new ObjectURL commits and old ObjectURL is now revoked.
    if (pendingHandler) {
      await (pendingHandler as () => Promise<void>)()
    }
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Revenue snapshot' }).getAttribute('src')).toBe(
        'blob:kumi-slide-lifecycle-2'
      )
      expect(revokedUrls).toContain('blob:kumi-slide-lifecycle-1')
    })
    expect(revokedUrls).not.toContain('blob:kumi-slide-lifecycle-2')

    unmount()
    expect(revokedUrls).toContain('blob:kumi-slide-lifecycle-2')
  })

  it('marks background body siblings inert while SlidesPresentationOverlay is open, preserves pre-existing inert siblings, and traps focus across non-button focusables', async () => {
    const pptx = await createSamplePptx()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-slide-inert')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const externalSibling = document.createElement('div')
    externalSibling.setAttribute('data-testid', 'external-sibling')
    document.body.appendChild(externalSibling)

    const preInertSibling = document.createElement('div')
    preInertSibling.setAttribute('data-testid', 'pre-inert-sibling')
    preInertSibling.inert = true
    preInertSibling.setAttribute('inert', '')
    document.body.appendChild(preInertSibling)

    try {
      const { container, unmount } = render(
        <SlidesViewer source={{ kind: 'bytes', bytes: pptx }} name="inert-trap.pptx" />
      )

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 2, name: 'Quarterly Review' })).toBeTruthy()
      })

      expect(Boolean(container.inert)).toBe(false)
      expect(container.hasAttribute('inert')).toBe(false)
      expect(Boolean(externalSibling.inert)).toBe(false)
      expect(externalSibling.hasAttribute('inert')).toBe(false)
      expect(preInertSibling.inert).toBe(true)

      const fullscreenBtn = screen.getByRole('button', { name: 'Fullscreen' })
      fullscreenBtn.focus()
      fireEvent.click(fullscreenBtn)

      const dialog = await screen.findByRole('dialog')
      // Direct body siblings outside the overlay root are marked inert while open.
      expect(container.inert).toBe(true)
      expect(container.hasAttribute('inert')).toBe(true)
      expect(externalSibling.inert).toBe(true)
      expect(externalSibling.hasAttribute('inert')).toBe(true)
      expect(preInertSibling.inert).toBe(true)
      expect(Boolean(dialog.parentElement?.inert)).toBe(false)
      expect(dialog.parentElement?.hasAttribute('inert')).toBe(false)

      // Inject a link inside the overlay (simulating a slide hyperlink) and verify Tab/Shift+Tab cycle includes non-button focusables.
      const slideLink = document.createElement('a')
      slideLink.href = 'https://example.com'
      slideLink.textContent = 'Reference link'
      dialog.prepend(slideLink)

      const exitBtn = dialog.querySelector(
        'button[aria-label="Exit fullscreen"]'
      ) as HTMLButtonElement | null // Why: narrowing Element to HTMLButtonElement for focus trap verification inside dialog.
      expect(exitBtn).not.toBeNull()
      if (!exitBtn) return
      exitBtn.focus()
      expect(document.activeElement).toBe(exitBtn)

      fireEvent.keyDown(window, { key: 'Tab' })
      expect(document.activeElement).toBe(slideLink)

      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(exitBtn)

      // Escape closes overlay and restores prior inert states (non-inert siblings cleared, pre-inert preserved).
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      expect(container.inert).toBe(false)
      expect(container.hasAttribute('inert')).toBe(false)
      expect(externalSibling.inert).toBe(false)
      expect(externalSibling.hasAttribute('inert')).toBe(false)
      expect(preInertSibling.inert).toBe(true)
      expect(preInertSibling.hasAttribute('inert')).toBe(true)
      expect(document.activeElement).toBe(fullscreenBtn)

      // Unmount while open also restores inert cleanly.
      fireEvent.click(fullscreenBtn)
      await screen.findByRole('dialog')
      expect(externalSibling.inert).toBe(true)
      unmount()
      expect(externalSibling.inert).toBe(false)
      expect(externalSibling.hasAttribute('inert')).toBe(false)
      expect(preInertSibling.inert).toBe(true)
    } finally {
      externalSibling.remove()
      preInertSibling.remove()
    }
  })
})
