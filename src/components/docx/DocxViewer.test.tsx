// Unit tests for DocxViewer, docxViewerPlugin, and streaming ZIP preflight/sanitization using real @zip.js/zip.js archives.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter
} from '@zip.js/zip.js'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import {
  assertSafeZipEntryPath,
  DEFAULT_DOCX_LABELS,
  DocxPreflightError,
  DocxViewer,
  docxViewerPlugin,
  preflightAndSanitizeDocxZip
} from './index.js'
import { applyShadowFindMarks, hardenRenderedShadowDom, sanitizeDocxCss } from './DocxViewer.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

function buildDocumentXml(paragraphs: readonly string[]): string {
  const body = paragraphs
    .map(
      (text) =>
        `<w:p><w:r><w:t>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</w:t></w:r></w:p>`
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${body}</w:body>
</w:document>`
}

async function buildZipArchive(
  entries: ReadonlyArray<{
    readonly name: string
    readonly content: string | Uint8Array
    readonly level?: number
  }>
): Promise<Uint8Array> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const entry of entries) {
    const reader =
      typeof entry.content === 'string'
        ? new TextReader(entry.content)
        : new Uint8ArrayReader(entry.content)
    await writer.add(entry.name, reader, { level: entry.level ?? 6 })
  }
  return await writer.close()
}

async function buildMinimalDocx(
  options: {
    readonly paragraphs?: readonly string[]
    readonly documentRelsXml?: string
    readonly documentXmlOverride?: string
    readonly extraEntries?: ReadonlyArray<{
      readonly name: string
      readonly content: string | Uint8Array
      readonly level?: number
    }>
  } = {}
): Promise<Uint8Array> {
  const entries: Array<{
    readonly name: string
    readonly content: string | Uint8Array
    readonly level?: number
  }> = [
    { name: '[Content_Types].xml', content: CONTENT_TYPES_XML },
    { name: '_rels/.rels', content: ROOT_RELS_XML },
    {
      name: 'word/document.xml',
      content:
        options.documentXmlOverride ??
        buildDocumentXml(options.paragraphs ?? ['Hello Kumi DOCX', 'Second Kumi paragraph'])
    }
  ]

  if (options.documentRelsXml) {
    entries.push({ name: 'word/_rels/document.xml.rels', content: options.documentRelsXml })
  }
  if (options.extraEntries) {
    entries.push(...options.extraEntries)
  }

  return await buildZipArchive(entries)
}

describe('preflightAndSanitizeDocxZip security defenses', () => {
  it('blocks streaming ZIP bombs exceeding compression ratio and uncompressed byte limits', async () => {
    // 256 KiB of repeated bytes compresses to a few hundred bytes -> ratio well above 100:1.
    const bombPayload = 'A'.repeat(256 * 1024)
    const ratioBombZip = await buildZipArchive([
      { name: 'word/bomb.txt', content: bombPayload, level: 9 }
    ])

    await expect(
      preflightAndSanitizeDocxZip(ratioBombZip, {
        maxCompressionRatio: 50,
        ratioCheckMinBytes: 32 * 1024,
        maxUncompressedBytes: 10 * 1024 * 1024
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof DocxPreflightError && err.code === 'COMPRESSION_RATIO_EXCEEDED'
    )

    // Uncompressed total byte cap catches archives that stay under compression ratio (level 0 stored).
    const largeStored = new Uint8Array(40 * 1024)
    for (let i = 0; i < largeStored.length; i += 1) {
      largeStored[i] = (i * 31) & 0xff
    }
    const sizeBombZip = await buildZipArchive([
      { name: 'word/media/data.bin', content: largeStored, level: 0 }
    ])

    await expect(
      preflightAndSanitizeDocxZip(sizeBombZip, {
        maxUncompressedBytes: 16 * 1024
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof DocxPreflightError && err.code === 'UNCOMPRESSED_SIZE_EXCEEDED'
    )
  })

  it('rejects archives exceeding maxEntryCount', async () => {
    const entries = Array.from({ length: 6 }, (_, idx) => ({
      name: `word/part-${idx}.txt`,
      content: 'ok'
    }))
    const zip = await buildZipArchive(entries)

    await expect(preflightAndSanitizeDocxZip(zip, { maxEntryCount: 4 })).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'TOO_MANY_ENTRIES'
    )
  })

  it('rejects Zip-Slip traversal, absolute, UNC, drive-letter, and NUL-byte paths', async () => {
    const maliciousPaths = [
      '../evil.xml',
      'word/../../etc/passwd',
      '/etc/passwd',
      '\\\\unc\\share\\file.xml',
      'C:\\windows\\win.ini',
      'word/doc\0.xml'
    ]

    for (const badPath of maliciousPaths) {
      expect(() => assertSafeZipEntryPath(badPath)).toThrow(DocxPreflightError)
    }

    const zipSlipArchive = await buildZipArchive([{ name: '../evil.xml', content: '<root/>' }])
    await expect(preflightAndSanitizeDocxZip(zipSlipArchive)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'ZIP_SLIP'
    )
  })

  it('rejects XML <!DOCTYPE> and <!ENTITY> declarations (Billion Laughs / XXE)', async () => {
    const xxeDocx = await buildMinimalDocx({
      documentXmlOverride: `<?xml version="1.0"?>
<!DOCTYPE foo [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;">
]>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`
    })

    await expect(preflightAndSanitizeDocxZip(xxeDocx)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'FORBIDDEN_XML'
    )

    const entityOnlyDocx = await buildMinimalDocx({
      documentXmlOverride: `<?xml version="1.0"?><!ENTITY xxe SYSTEM "file:///etc/passwd"><w:document/>`
    })

    await expect(preflightAndSanitizeDocxZip(entityOnlyDocx)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'FORBIDDEN_XML'
    )
  })

  it('strips TargetMode="External" tracking pixel images and unsafe hyperlinks from word/_rels/*.rels before docx-preview', async () => {
    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdTrack" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://tracker.evil.example/pixel.png" TargetMode="External"/>
  <Relationship Id="rIdJs" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>
  <Relationship Id="rIdSafeLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/docs" TargetMode="External"/>
  <Relationship Id="rIdLocalImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>
</Relationships>`

    const docxBytes = await buildMinimalDocx({ documentRelsXml: relsXml })
    const result = await preflightAndSanitizeDocxZip(docxBytes)

    expect(result.strippedExternalRelationships).toBe(2)

    // Inspect the repackaged ZIP to prove tracking pixel & javascript: link were removed prior to DOM mount.
    const reader = new ZipReader(new Uint8ArrayReader(result.sanitizedBytes), {
      useWebWorkers: false
    })
    try {
      const entries = await reader.getEntries()
      const relsEntry = entries.find((entry) => entry.filename === 'word/_rels/document.xml.rels')
      expect(relsEntry).toBeDefined()
      expect(relsEntry?.directory).toBe(false)
      if (relsEntry && !relsEntry.directory) {
        const sanitizedRelsText = await relsEntry.getData(new TextWriter(), {
          useWebWorkers: false
        })
        expect(sanitizedRelsText).not.toContain('tracker.evil.example')
        expect(sanitizedRelsText).not.toContain('javascript:')
        expect(sanitizedRelsText).toContain('https://example.com/docs')
        expect(sanitizedRelsText).toContain('media/logo.png')
      }
    } finally {
      await reader.close()
    }
  })
})

describe('DocxViewer and docxViewerPlugin', () => {
  it('renders DOCX strictly inside Shadow DOM without leaking styles into document.head and supports in-shadow find', async () => {
    const docxBytes = await buildMinimalDocx({
      paragraphs: ['Quarterly Kumi Summary', 'Kumi Shadow Isolation Verified']
    })
    const originalBuffer = docxBytes.slice().buffer
    const headStylesBefore = document.head.querySelectorAll('style').length
    const rootRef = createRef<HTMLDivElement>()

    const { container } = render(
      <DocxViewer
        ref={rootRef}
        data-testid="docx-standalone"
        source={{ kind: 'bytes', bytes: originalBuffer }}
        name="summary.docx"
      />
    )

    const root = screen.getByTestId('docx-standalone')
    expect(rootRef.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)

    await waitFor(() => {
      expect(root.getAttribute('data-viewer-status')).toBe('ready')
    })

    // Caller ArrayBuffer must never be neutered.
    expect(originalBuffer.byteLength).toBe(docxBytes.byteLength)

    // Styles injected by docx-preview stay inside the ShadowRoot and never leak into document.head.
    expect(document.head.querySelectorAll('style').length).toBe(headStylesBefore)

    const shadowHost = container.querySelector('[data-slot="docx-shadow-host"]')
    expect(shadowHost).not.toBeNull()
    const shadowRoot = shadowHost?.shadowRoot
    expect(shadowRoot).not.toBeNull()
    expect(shadowRoot?.textContent).toContain('Quarterly Kumi Summary')
    expect(shadowRoot?.textContent).toContain('Kumi Shadow Isolation Verified')
    expect(shadowRoot?.querySelectorAll('style').length).toBeGreaterThanOrEqual(1)

    // In-shadow find via ViewerFindBar highlights matches inside ShadowRoot and cycles active match.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByPlaceholderText('Find...')
    fireEvent.change(findInput, { target: { value: 'kumi' } })

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy()
    })

    const marks = shadowRoot?.querySelectorAll('mark[data-kumi-find-mark]')
    expect(marks?.length).toBe(2)
    expect(marks?.[0]?.hasAttribute('data-active')).toBe(true)
    expect(marks?.[1]?.hasAttribute('data-active')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy()
    })
    expect(marks?.[0]?.hasAttribute('data-active')).toBe(false)
    expect(marks?.[1]?.hasAttribute('data-active')).toBe(true)
  })

  it('transitions to error state when given a malicious DOCX containing XML DOCTYPE', async () => {
    const evilDocx = await buildMinimalDocx({
      documentXmlOverride: '<?xml version="1.0"?><!DOCTYPE bomb><w:document/>'
    })

    render(<DocxViewer source={{ kind: 'bytes', bytes: evilDocx }} name="evil.docx" />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('DOCTYPE')
  })

  it('exposes docxViewerPlugin with initialStatus="loading" and integrates with FileViewer', async () => {
    const plugin = docxViewerPlugin()
    expect(plugin.id).toBe('kumi:docx')
    expect(plugin.initialStatus).toBe('loading')
    expect(plugin.capabilities).toEqual({
      zoom: true,
      find: true,
      fullscreen: true
    })
    expect(
      plugin.canHandle({
        name: 'proposal.docx',
        source: { kind: 'bytes', bytes: new Uint8Array() }
      })
    ).toBe(true)
    expect(
      plugin.canHandle({
        name: 'upload',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        source: { kind: 'bytes', bytes: new Uint8Array() }
      })
    ).toBe(true)
    expect(
      plugin.canHandle({ name: 'report.pdf', source: { kind: 'bytes', bytes: new Uint8Array() } })
    ).toBe(false)

    const docxBytes = await buildMinimalDocx({ paragraphs: ['Plugin rendered content'] })
    const registry = createViewerRegistry().use(plugin)
    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'proposal.docx',
          source: { kind: 'bytes', bytes: docxBytes }
        }}
      />
    )

    await waitFor(() => {
      const host = container.querySelector('[data-slot="docx-shadow-host"]')
      expect(host?.shadowRoot?.textContent).toContain('Plugin rendered content')
    })
  })

  it('honors unstyled mode and aborts cleanly when switching resources mid-flight', async () => {
    const firstDocx = await buildMinimalDocx({ paragraphs: ['Stale first DOCX'] })
    const secondDocx = await buildMinimalDocx({ paragraphs: ['Fresh second DOCX'] })

    let abortObserved = false
    let resolveFirst:
      | ((value: { readonly kind: 'bytes'; readonly bytes: Uint8Array }) => void)
      | undefined

    const { rerender, container } = render(
      <DocxViewer
        data-testid="docx-unstyled"
        unstyled
        source={{
          kind: 'loader',
          load: (signal) =>
            new Promise((resolve) => {
              signal.addEventListener('abort', () => {
                abortObserved = true
              })
              resolveFirst = resolve
            })
        }}
        name="first.docx"
      />
    )

    const root = screen.getByTestId('docx-unstyled')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)

    rerender(
      <DocxViewer
        data-testid="docx-unstyled"
        unstyled
        source={{ kind: 'bytes', bytes: secondDocx }}
        name="second.docx"
      />
    )

    expect(abortObserved).toBe(true)
    resolveFirst?.({ kind: 'bytes', bytes: firstDocx })

    await waitFor(() => {
      const host = container.querySelector('[data-slot="docx-shadow-host"]')
      expect(host?.shadowRoot?.textContent).toContain('Fresh second DOCX')
      expect(host?.shadowRoot?.textContent).not.toContain('Stale first DOCX')
    })

    expect(container.querySelector('.kumi-docx-viewer')).toBeNull()
  })

  it('keeps in-page #bookmark hyperlinks without adding target="_blank"', async () => {
    const bookmarkDocx = await buildMinimalDocx({
      documentXmlOverride: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:hyperlink w:anchor="section1">
        <w:r><w:t>Jump to Section 1</w:t></w:r>
      </w:hyperlink>
    </w:p>
  </w:body>
</w:document>`
    })

    const { container } = render(
      <DocxViewer source={{ kind: 'bytes', bytes: bookmarkDocx }} name="bookmarks.docx" />
    )

    await waitFor(() => {
      const host = container.querySelector('[data-slot="docx-shadow-host"]')
      const anchor = host?.shadowRoot?.querySelector('a[href="#section1"]')
      expect(anchor).not.toBeNull()
      expect(anchor?.getAttribute('target')).toBeNull()
    })
  })

  it('strips aFChunk unconditionally and strips remote URLs (including /\\ and \\\\) on all non-hyperlink relationships', async () => {
    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="afchunk.html"/>
  <Relationship Id="rIdTpl" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="https://evil.example/tpl.dotm"/>
  <Relationship Id="rIdOle" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="\\\\evil.example\\share\\obj.bin"/>
  <Relationship Id="rIdVideo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/video" Target="/\\evil.example/v.mp4"/>
  <Relationship Id="rIdAudio" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="file:///etc/passwd"/>
  <Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="//evil.example/pixel.png"/>
  <Relationship Id="rIdLocalStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

    const docxBytes = await buildMinimalDocx({ documentRelsXml: relsXml })
    const result = await preflightAndSanitizeDocxZip(docxBytes)
    expect(result.strippedExternalRelationships).toBe(6)

    const reader = new ZipReader(new Uint8ArrayReader(result.sanitizedBytes), {
      useWebWorkers: false
    })
    try {
      const entries = await reader.getEntries()
      const relsEntry = entries.find((entry) => entry.filename === 'word/_rels/document.xml.rels')
      expect(relsEntry && !relsEntry.directory).toBe(true)
      if (relsEntry && !relsEntry.directory) {
        const sanitizedRelsText = await relsEntry.getData(new TextWriter(), {
          useWebWorkers: false
        })
        expect(sanitizedRelsText).not.toContain('afchunk.html')
        expect(sanitizedRelsText).not.toContain('evil.example')
        expect(sanitizedRelsText).not.toContain('/etc/passwd')
        expect(sanitizedRelsText).toContain('styles.xml')
      }
    } finally {
      await reader.close()
    }
  })

  it('strips VML/SVG <funciri> external url() exfiltration, allows blob: image src, and blocks sanitizeDocxCss \\2f * comment smuggling', () => {
    // Multi-pass sanitizeDocxCss defeats \2f * comment smuggling and nested escapes.
    const smuggledCss = [
      '.a { background: u\\2f *x*\\2f rl(https://evil.example/a.png); }',
      '@\\69\\2f *x*\\2f mport url("https://evil.example/leak.css");',
      '.b { background: url(blob:https://app.example/1234-5678); }',
      '.c { filter: url(#local-shadow); }'
    ].join('\n')
    const cleanCss = sanitizeDocxCss(smuggledCss)
    expect(cleanCss.toLowerCase()).not.toContain('evil.example')
    expect(cleanCss.toLowerCase()).not.toContain('@import')
    expect(cleanCss).toContain('url(blob:https://app.example/1234-5678)')
    expect(cleanCss).toContain('url(#local-shadow)')

    // hardenRenderedShadowDom strips external url() from ALL SVG presentation attributes while keeping #fragments and blob: img src.
    const inertDoc = document.implementation.createHTMLDocument('')
    const root = inertDoc.createElement('div')
    root.innerHTML = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      '<path fill="url(https://evil.example/fill.svg#f)" stroke="u/**/rl(https://evil.example/s)" filter="url(https://evil.example/flt)" clip-path="url(https://evil.example/c)" mask="url(https://evil.example/m)" marker-start="url(https://evil.example/ms)" marker-mid="url(https://evil.example/mm)" marker-end="url(#safe-arrow)" cursor="url(https://evil.example/cur.png), pointer" />',
      '<rect fill="url(#local-grad)" stroke="#111" />',
      '</svg>',
      '<img id="blob-img" src="blob:https://app.example/abc-123" />',
      '<img id="remote-img" src="https://evil.example/track.png" />',
      '<a id="data-link" href="da&#9;ta:image/png;base64,iVBORw0KGgo=">Bad</a>'
    ].join('')

    hardenRenderedShadowDom(root)

    expect(root.innerHTML.toLowerCase()).not.toContain('evil.example')
    const path = root.querySelector('path')
    expect(path?.getAttribute('fill')).toBe('none')
    expect(path?.getAttribute('stroke')).toBe('none')
    expect(path?.getAttribute('filter')).toBe('none')
    expect(path?.getAttribute('clip-path')).toBe('none')
    expect(path?.getAttribute('mask')).toBe('none')
    expect(path?.getAttribute('marker-start')).toBe('none')
    expect(path?.getAttribute('marker-mid')).toBe('none')
    expect(path?.getAttribute('marker-end')).toBe('url(#safe-arrow)')
    expect(path?.getAttribute('cursor')).toBe('none, pointer')
    const rect = root.querySelector('rect')
    expect(rect?.getAttribute('fill')).toBe('url(#local-grad)')
    expect(root.querySelector('#blob-img')?.getAttribute('src')).toBe(
      'blob:https://app.example/abc-123'
    )
    expect(root.querySelector('#remote-img')?.getAttribute('src')).toBeNull()
    expect(root.querySelector('#data-link')?.getAttribute('href')).toBeNull()
  })

  it('omits SHADOW_THEME_STYLES and .kumi-docx-body when unstyled={true}, and preserves readable foreground rule when inWrapper={false}', async () => {
    const docxBytes = await buildMinimalDocx({ paragraphs: ['Contrast check'] })

    const unstyledRender = render(
      <DocxViewer unstyled source={{ kind: 'bytes', bytes: docxBytes }} name="plain.docx" />
    )
    await waitFor(() => {
      const host = unstyledRender.container.querySelector('[data-slot="docx-shadow-host"]')
      expect(host?.shadowRoot?.textContent).toContain('Contrast check')
    })
    const unstyledShadow = unstyledRender.container.querySelector(
      '[data-slot="docx-shadow-host"]'
    )?.shadowRoot
    expect(unstyledShadow?.querySelector('style[data-kumi-docx-theme]')).toBeNull()
    expect(unstyledShadow?.querySelector('.kumi-docx-body')).toBeNull()
    unstyledRender.unmount()

    const unwrappedRender = render(
      <DocxViewer
        inWrapper={false}
        source={{ kind: 'bytes', bytes: docxBytes }}
        name="unwrapped.docx"
      />
    )
    await waitFor(() => {
      const host = unwrappedRender.container.querySelector('[data-slot="docx-shadow-host"]')
      expect(host?.shadowRoot?.textContent).toContain('Contrast check')
    })
    const unwrappedShadow = unwrappedRender.container.querySelector(
      '[data-slot="docx-shadow-host"]'
    )?.shadowRoot
    const themeStyle = unwrappedShadow?.querySelector('style[data-kumi-docx-theme]')
    expect(themeStyle?.textContent).toContain('.kumi-docx-body > section.docx')
    expect(themeStyle?.textContent).toContain('background-color: #ffffff')
    expect(themeStyle?.textContent).toContain('color: #181a1f')
    expect(themeStyle?.textContent).toContain('var(--kumi-fg')
  })

  it('sanitizes marker funciri attribute and sizes outer zoom sizer to naturalWidth * zoom x naturalHeight * zoom', async () => {
    const inertDoc = document.implementation.createHTMLDocument('')
    const root = inertDoc.createElement('div')
    root.innerHTML =
      '<svg><path marker="url(https://evil.test/m.svg#a)" /><path marker="url(#local-marker)" /></svg>'
    hardenRenderedShadowDom(root)
    const paths = root.querySelectorAll('path')
    expect(paths[0]?.getAttribute('marker')).toBe('none')
    expect(paths[1]?.getAttribute('marker')).toBe('url(#local-marker)')

    const docxBytes = await buildMinimalDocx({ paragraphs: ['Zoom sizer test'] })
    const { container } = render(
      <DocxViewer source={{ kind: 'bytes', bytes: docxBytes }} name="zoom.docx" />
    )
    const host = container.querySelector('[data-slot="docx-shadow-host"]')
    expect(host).not.toBeNull()
    if (host) {
      Object.defineProperty(host, 'offsetWidth', { configurable: true, value: 800 })
      Object.defineProperty(host, 'offsetHeight', { configurable: true, value: 1200 })
    }

    await waitFor(() => {
      expect(host?.shadowRoot?.textContent).toContain('Zoom sizer test')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    await waitFor(() => {
      const sizer = container.querySelector('[data-slot="docx-zoom-sizer"]')
      expect(sizer?.getAttribute('style')).toContain('width: 600px')
      expect(sizer?.getAttribute('style')).toContain('height: 900px')
    })
  })

  it('uses WCAG AA accent foreground token on active find highlight in SHADOW_THEME_STYLES', async () => {
    const docxBytes = await buildMinimalDocx({ paragraphs: ['Find contrast token check'] })
    const { container } = render(
      <DocxViewer source={{ kind: 'bytes', bytes: docxBytes }} name="contrast.docx" />
    )

    await waitFor(() => {
      const host = container.querySelector('[data-slot="docx-shadow-host"]')
      expect(host?.shadowRoot?.textContent).toContain('Find contrast token check')
    })

    const shadowRoot = container.querySelector('[data-slot="docx-shadow-host"]')?.shadowRoot
    const themeCss = shadowRoot?.querySelector('style[data-kumi-docx-theme]')?.textContent ?? ''
    expect(themeCss).toContain('mark[data-kumi-find-mark][data-active]')
    expect(themeCss).toContain('color: var(--kumi-accent-fg, #ffffff)')
    expect(themeCss).not.toContain('color: #111317')
  })

  it('preserves legitimate CSS string escapes (quotes, backslashes, literal comments) while blocking smuggling', () => {
    const cssWithStringEscapes = [
      'li::before { content: "\\""; }',
      'p::after { content: "\\\\"; }',
      'span::before { content: "a\\"b\\\\c"; }',
      "em::before { content: '\\'\\\\'; }",
      'div::before { content: "/* keep literal */"; }',
      '.smuggled-quote { --x: \\22; background: u\\2f *x*\\2f rl(https://evil.example/a.png); }',
      '@\\69\\2f *x*\\2f mport url("https://evil.example/leak.css");'
    ].join('\n')

    const clean = sanitizeDocxCss(cssWithStringEscapes)
    expect(clean).toContain('content: "\\""')
    expect(clean).toContain('content: "\\\\"')
    expect(clean).toContain('content: "a\\"b\\\\c"')
    expect(clean).toContain("content: '\\'\\\\'")
    expect(clean).toContain('content: "/* keep literal */"')
    expect(clean.toLowerCase()).not.toContain('evil.example')
    expect(clean.toLowerCase()).not.toContain('@import')
  })

  it('strips base, meta, form, template, audio, video, source, math tags and background, poster, and non-img src attributes', () => {
    const inertDoc = document.implementation.createHTMLDocument('')
    const root = inertDoc.createElement('div')
    root.innerHTML = [
      '<base href="https://evil.example/" />',
      '<meta http-equiv="refresh" content="0;url=https://evil.example/" />',
      '<form action="https://evil.example/submit"><input name="secret" /></form>',
      '<template><script>alert(1)</script></template>',
      '<audio src="https://evil.example/a.mp3"><source src="https://evil.example/a.ogg" /></audio>',
      '<video poster="https://evil.example/poster.png" src="https://evil.example/v.mp4"><source src="https://evil.example/v.webm" /></video>',
      '<math><mi>x</mi></math>',
      '<table id="tbl" background="https://evil.example/tbl.png"><tbody><tr><td id="cell" background="https://evil.example/td.png">Safe Cell</td></tr></tbody></table>',
      '<div id="attr-host" poster="https://evil.example/p.png" src="https://evil.example/d.js" srcset="https://evil.example/2x.png 2x">Safe Div</div>',
      '<input id="img-input" type="image" src="blob:https://app.example/input-blob" />',
      '<svg xmlns="http://www.w3.org/2000/svg"><image id="svg-img" src="https://evil.example/svg.png" href="blob:https://app.example/svg-ok" /></svg>',
      '<img id="safe-img" src="blob:https://app.example/ok" />'
    ].join('')

    hardenRenderedShadowDom(root)

    expect(root.querySelector('base')).toBeNull()
    expect(root.querySelector('meta')).toBeNull()
    expect(root.querySelector('form')).toBeNull()
    expect(root.querySelector('template')).toBeNull()
    expect(root.querySelector('audio')).toBeNull()
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector('source')).toBeNull()
    expect(root.querySelector('math')).toBeNull()

    expect(root.querySelector('#tbl')?.hasAttribute('background')).toBe(false)
    expect(root.querySelector('#cell')?.hasAttribute('background')).toBe(false)
    expect(root.querySelector('#cell')?.textContent).toBe('Safe Cell')

    const attrHost = root.querySelector('#attr-host')
    expect(attrHost?.hasAttribute('poster')).toBe(false)
    expect(attrHost?.hasAttribute('src')).toBe(false)
    expect(attrHost?.hasAttribute('srcset')).toBe(false)
    expect(attrHost?.textContent).toBe('Safe Div')

    expect(root.querySelector('#img-input')?.hasAttribute('src')).toBe(false)
    expect(root.querySelector('#svg-img')?.hasAttribute('src')).toBe(false)
    expect(root.querySelector('#svg-img')?.getAttribute('href')).toBe(
      'blob:https://app.example/svg-ok'
    )
    expect(root.querySelector('#safe-img')?.getAttribute('src')).toBe('blob:https://app.example/ok')
    expect(root.innerHTML.toLowerCase()).not.toContain('evil.example')
  })

  it('rejects duplicate ZIP entry names (exact, case-variant, and path-normalized) with INVALID_ARCHIVE', async () => {
    // 1. Exact duplicate entry names crafted by patching two distinct same-length filenames in a valid ZIP.
    const rawZip = await buildZipArchive([
      { name: 'word/doc1.xml', content: '<w:document/>', level: 0 },
      { name: 'word/doc2.xml', content: '<w:document/>', level: 0 }
    ])
    const dupZip = rawZip.slice()
    const needle = new TextEncoder().encode('word/doc2.xml')
    const replacement = new TextEncoder().encode('word/doc1.xml')
    let patchCount = 0
    for (let i = 0; i <= dupZip.length - needle.length; i += 1) {
      let match = true
      for (let j = 0; j < needle.length; j += 1) {
        if (dupZip[i + j] !== needle[j]) {
          match = false
          break
        }
      }
      if (match) {
        dupZip.set(replacement, i)
        patchCount += 1
      }
    }
    expect(patchCount).toBe(2)

    await expect(preflightAndSanitizeDocxZip(dupZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'INVALID_ARCHIVE'
    )

    // 2. Case-variant duplicate entry names violate OPC uniqueness.
    const caseDupZip = await buildZipArchive([
      { name: 'word/document.xml', content: '<w:document/>' },
      { name: 'WORD/DOCUMENT.XML', content: '<w:document/>' }
    ])
    await expect(preflightAndSanitizeDocxZip(caseDupZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'INVALID_ARCHIVE'
    )

    // 3. Path-normalized duplicate entry names (`word/./document.xml`).
    const dotDupZip = await buildZipArchive([
      { name: 'word/document.xml', content: '<w:document/>' },
      { name: 'word/./document.xml', content: '<w:document/>' }
    ])
    await expect(preflightAndSanitizeDocxZip(dotDupZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof DocxPreflightError && err.code === 'INVALID_ARCHIVE'
    )
  })

  it('guards empty queries and skips <style>/<script>/<noscript>/<template> text nodes in applyShadowFindMarks', () => {
    const root = document.createElement('div')
    root.innerHTML = [
      '<style>.kumi { color: red; }</style>',
      '<script>const kumi = 1;</script>',
      '<noscript>kumi fallback</noscript>',
      '<template><p>kumi template</p></template>',
      '<p>Hello Kumi document with kumi text</p>'
    ].join('')

    // Empty query must immediately return [] without entering an infinite loop.
    expect(applyShadowFindMarks(root, '', false)).toEqual([])
    expect(root.querySelectorAll('mark[data-kumi-find-mark]').length).toBe(0)

    // Matching inside paragraph text creates marks while leaving <style>, <script>, <noscript>, and <template> untouched.
    const marks = applyShadowFindMarks(root, 'kumi', false)
    expect(marks.length).toBe(2)
    expect(marks.map((m) => m.textContent)).toEqual(['Kumi', 'kumi'])
    expect(root.querySelector('style')?.innerHTML).toBe('.kumi { color: red; }')
    expect(root.querySelector('style mark')).toBeNull()
    expect(root.querySelector('script')?.textContent).toBe('const kumi = 1;')
    expect(root.querySelector('noscript mark')).toBeNull()
    expect(root.querySelector('template')?.innerHTML).toBe('<p>kumi template</p>')
  })

  it('strips area unsafe hrefs, formaction/action/srcdoc/ping, and blocks blob: URLs when useBase64URL is true (P1-3)', () => {
    const inertDoc = document.implementation.createHTMLDocument('')
    const root = inertDoc.createElement('div')
    const safePngData = 'data:image/png;base64,iVBORw0KGgo='
    root.innerHTML = [
      '<style>.bg-blob { background: url(blob:https://app.example/evil); } .bg-data { background: url(data:image/png;base64,iVBORw0KGgo=); }</style>',
      '<map name="m">',
      '<area id="bad-area" href="javascript:alert(1)" ping="https://evil.example/ping" />',
      '<area id="data-area" href="data:text/html,<script>alert(1)</script>" />',
      '<area id="safe-area" href="https://example.com/page" ping="https://evil.example/track" />',
      '</map>',
      '<button id="btn" formaction="https://evil.example/steal" action="https://evil.example/a" srcdoc="<script>1</script>">Go</button>',
      '<a id="ping-link" href="https://example.com/ok" ping="https://evil.example/p">OK</a>',
      '<div id="blob-style" style="background: url(blob:https://app.example/inline-blob)">Box</div>',
      '<img id="blob-img" src="blob:https://app.example/evil-img" />',
      `<img id="data-img" src="${safePngData}" />`,
      '<svg xmlns="http://www.w3.org/2000/svg">',
      '<image id="svg-blob" href="blob:https://app.example/evil-svg" />',
      `<image id="svg-data" href="${safePngData}" />`,
      '</svg>'
    ].join('')

    hardenRenderedShadowDom(root, { useBase64URL: true })

    expect(root.querySelector('#bad-area')?.hasAttribute('href')).toBe(false)
    expect(root.querySelector('#bad-area')?.hasAttribute('ping')).toBe(false)
    expect(root.querySelector('#data-area')?.hasAttribute('href')).toBe(false)
    const safeArea = root.querySelector('#safe-area')
    expect(safeArea?.getAttribute('href')).toBe('https://example.com/page')
    expect(safeArea?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(safeArea?.getAttribute('target')).toBe('_blank')
    expect(safeArea?.hasAttribute('ping')).toBe(false)

    const btn = root.querySelector('#btn')
    expect(btn?.hasAttribute('formaction')).toBe(false)
    expect(btn?.hasAttribute('action')).toBe(false)
    expect(btn?.hasAttribute('srcdoc')).toBe(false)

    expect(root.querySelector('#ping-link')?.hasAttribute('ping')).toBe(false)
    expect(root.querySelector('#blob-img')?.hasAttribute('src')).toBe(false)
    expect(root.querySelector('#data-img')?.getAttribute('src')).toBe(safePngData)
    expect(root.querySelector('#svg-blob')?.hasAttribute('href')).toBe(false)
    expect(root.querySelector('#svg-data')?.getAttribute('href')).toBe(safePngData)

    expect(root.querySelector('#blob-style')?.getAttribute('style') ?? '').not.toContain('blob:')
    const styleText = root.querySelector('style')?.textContent ?? ''
    expect(styleText).not.toContain('blob:')
    expect(styleText).toContain(safePngData)
  })

  it('measures the first rendered page section height on Fit page so multi-page DOCX documents do not shrink to ~10% (P1-5)', async () => {
    const docxBytes = await buildMinimalDocx({
      paragraphs: ['Page 1 content', 'Page 2 content']
    })

    const { container } = render(
      <DocxViewer
        data-testid="docx-fit-page"
        source={{ kind: 'bytes', bytes: docxBytes }}
        name="multipage.docx"
      />
    )

    const root = screen.getByTestId('docx-fit-page')
    await waitFor(() => {
      expect(root.getAttribute('data-viewer-status')).toBe('ready')
    })

    const viewport = container.querySelector('[data-slot="docx-scroll-viewport"]')
    const shadowHost = container.querySelector('[data-slot="docx-shadow-host"]')
    const firstPage = shadowHost?.shadowRoot?.querySelector<HTMLElement>(
      'section.docx, .docx-wrapper > section'
    )
    expect(viewport).not.toBeNull()
    expect(shadowHost).not.toBeNull()
    expect(firstPage).not.toBeNull()

    if (viewport && shadowHost && firstPage) {
      // Simulate 10-page document (host 800x10000) with page 1 measuring 800x1000 inside an 832x832 viewport (avail 800x800).
      vi.spyOn(viewport, 'clientWidth', 'get').mockReturnValue(832)
      vi.spyOn(viewport, 'clientHeight', 'get').mockReturnValue(832)
      vi.spyOn(shadowHost as HTMLElement, 'offsetWidth', 'get').mockReturnValue(800)
      vi.spyOn(shadowHost as HTMLElement, 'offsetHeight', 'get').mockReturnValue(10_000)
      vi.spyOn(firstPage, 'offsetWidth', 'get').mockReturnValue(800)
      vi.spyOn(firstPage, 'offsetHeight', 'get').mockReturnValue(1_000)
    }

    fireEvent.click(screen.getByRole('button', { name: 'Fit page' }))

    await waitFor(() => {
      // availH / firstPage.offsetHeight = 800 / 1000 = 80% (NOT 800 / 10000 = 8%!).
      expect(screen.getByRole('button', { name: 'Zoom (80%)' }).textContent).toBe('80%')
    })
  })

  it('stabilizes inline url source props so parent re-renders do not re-fetch the DOCX file', async () => {
    const docxBytes = await buildMinimalDocx({ paragraphs: ['Cached DOCX body'] })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(new Uint8Array(docxBytes), {
          status: 200,
          headers: {
            'Content-Type':
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          }
        })
    )

    const { rerender } = render(
      <DocxViewer
        data-testid="docx-inline-url"
        source={{ kind: 'url', url: 'https://example.test/report.docx' }}
        name="report.docx"
      />
    )

    const root = screen.getByTestId('docx-inline-url')
    await waitFor(() => {
      expect(root.getAttribute('data-viewer-status')).toBe('ready')
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Re-render with a fresh inline source object referencing the same URL -> must NOT re-fetch.
    rerender(
      <DocxViewer
        data-testid="docx-inline-url"
        source={{ kind: 'url', url: 'https://example.test/report.docx' }}
        name="report.docx"
      />
    )
    await Promise.resolve()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('exports DEFAULT_DOCX_LABELS and wires custom DocxViewerLabels overrides to region and fullscreen chrome', async () => {
    expect(DEFAULT_DOCX_LABELS.documentRegion).toBe('Word document')
    expect(DEFAULT_DOCX_LABELS.fullscreenTitle('spec.docx')).toBe('spec.docx')

    const docxBytes = await buildMinimalDocx({ paragraphs: ['Localized DOCX body'] })
    render(
      <DocxViewer
        data-testid="docx-labels-test"
        source={{ kind: 'bytes', bytes: docxBytes }}
        name="spec.docx"
        labels={{
          documentRegion: 'Document Word',
          fullscreenTitle: (name) => `Plein écran: ${name}`,
          exitFullscreen: 'Quitter le plein écran'
        }}
      />
    )

    const root = screen.getByTestId('docx-labels-test')
    await waitFor(() => {
      expect(root.getAttribute('data-viewer-status')).toBe('ready')
    })

    expect(screen.getByRole('region', { name: 'Document Word' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('h2.kumi-sr-only')?.textContent).toBe('Plein écran: spec.docx')
    expect(dialog.querySelector('.kumi-lightbox-title')?.textContent).toBe('Plein écran: spec.docx')
    expect(screen.getByRole('button', { name: 'Quitter le plein écran' })).toBeTruthy()
  })
})
