// Unit and integration tests for SlidesViewer, slidesViewerPlugin, parsePptx, and createSlidesWorkerHandler (never imports worker.ts).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer, XmlParseError } from '../viewer/index.js'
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
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()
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

  it('stabilizes workerSrc/onSlideChange/initialSlide across re-renders and caps slide count in parsePptx (P1-4 & P2)', async () => {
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
        initialSlide={1}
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
        initialSlide={2}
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
})
