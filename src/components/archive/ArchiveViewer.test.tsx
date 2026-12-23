// Unit and integration tests for ArchiveViewer, archiveViewerPlugin, directory tree, lazy extraction, and ZIP security.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  builtinViewerPlugins,
  createViewerRegistry,
  FileViewer,
  type ViewerResource
} from '../viewer/index.js'
import {
  ArchiveError,
  ArchiveViewer,
  archiveViewerPlugin,
  extractArchiveEntry,
  readArchiveIndex,
  validateArchiveEntryPath
} from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function buildZipArchive(
  entries: ReadonlyArray<readonly [path: string, content: string, options?: { level?: number }]>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new Uint8ArrayWriter()
  const zip = new ZipWriter(writer, { useWebWorkers: false })
  for (const [path, content, options] of entries) {
    await zip.add(path, new TextReader(content), {
      useWebWorkers: false,
      level: options?.level
    })
  }
  await zip.close()
  return writer.getData()
}

async function createSampleArchive(): Promise<Uint8Array<ArrayBuffer>> {
  return buildZipArchive([
    ['docs/guide.md', '# Guide\nWelcome to Kumi.'],
    ['docs/nested/notes.txt', 'Hello from inside the ZIP archive!'],
    ['src/app.ts', 'export const answer = 42'],
    ['manifest.json', '{"name":"demo"}']
  ])
}

describe('readArchiveIndex and extractArchiveEntry security', () => {
  it('builds hierarchical folder/file tree and extracts single entries with inferred MIME', async () => {
    const bytes = await createSampleArchive()
    const index = await readArchiveIndex(bytes)

    expect(index.totalFiles).toBe(4)
    expect(index.totalFolders).toBe(3) // docs, docs/nested, src
    expect(index.tree.map((n) => n.name)).toEqual(['docs', 'src', 'manifest.json'])

    const extracted = await extractArchiveEntry(bytes, 'docs/nested/notes.txt')
    expect(extracted.name).toBe('notes.txt')
    expect(extracted.extension).toBe('txt')
    expect(extracted.mimeType).toBe('text/plain')
    expect(new TextDecoder().decode(extracted.bytes)).toBe('Hello from inside the ZIP archive!')
  })

  it('rejects Zip-Slip traversal, absolute paths, drive letters, UNC paths, and NUL bytes', async () => {
    const traversalZip = await buildZipArchive([['../secret.txt', 'nope']])
    await expect(readArchiveIndex(traversalZip)).rejects.toMatchObject({
      name: 'ArchiveError',
      code: 'ZIP_SLIP'
    })

    const absZip = await buildZipArchive([['/etc/shadow', 'nope']])
    await expect(readArchiveIndex(absZip)).rejects.toMatchObject({
      name: 'ArchiveError',
      code: 'ZIP_SLIP'
    })

    const driveZip = await buildZipArchive([['C:\\boot.ini', 'nope']])
    await expect(readArchiveIndex(driveZip)).rejects.toMatchObject({
      name: 'ArchiveError',
      code: 'ZIP_SLIP'
    })

    const uncZip = await buildZipArchive([['\\\\fileserver\\share\\doc.txt', 'nope']])
    await expect(readArchiveIndex(uncZip)).rejects.toMatchObject({
      name: 'ArchiveError',
      code: 'ZIP_SLIP'
    })

    expect(() => validateArchiveEntryPath('docs/bad\0.txt')).toThrowError(ArchiveError)
  })

  it('enforces maxEntryCount, maxUncompressedBytes, maxCompressionRatio, and maxEntryExtractBytes', async () => {
    const bombZip = await buildZipArchive([['bomb.txt', 'A'.repeat(80_000)]])

    await expect(readArchiveIndex(bombZip, { maxEntryCount: 0 })).rejects.toThrowError(
      /entry count/i
    )
    await expect(readArchiveIndex(bombZip, { maxUncompressedBytes: 4_096 })).rejects.toThrowError(
      ArchiveError
    )
    await expect(readArchiveIndex(bombZip, { maxCompressionRatio: 20 })).rejects.toThrowError(
      /compression ratio/i
    )
    await expect(
      extractArchiveEntry(bombZip, 'bomb.txt', { maxCompressionRatio: 20 })
    ).rejects.toMatchObject({
      name: 'ArchiveError',
      code: 'MAX_RATIO_EXCEEDED'
    })

    // Stored (level: 0) file passes ratio check, opens in index, and hits maxEntryExtractBytes during streaming extraction!
    const storedZip = await buildZipArchive([
      ['small.txt', 'ok', { level: 0 }],
      ['large.txt', 'X'.repeat(5_000), { level: 0 }]
    ])

    const index = await readArchiveIndex(storedZip, { maxUncompressedBytes: 50_000 })
    expect(index.totalFiles).toBe(2)

    const okFile = await extractArchiveEntry(storedZip, 'small.txt', {
      maxEntryExtractBytes: 1_024
    })
    expect(new TextDecoder().decode(okFile.bytes)).toBe('ok')

    await expect(
      extractArchiveEntry(storedZip, 'large.txt', { maxEntryExtractBytes: 1_024 })
    ).rejects.toThrowError(/single-file extraction limit/i)
  })
})

describe('ArchiveViewer and archiveViewerPlugin', () => {
  it('renders tree with expand/collapse, filters entries, and extracts clicked file via onOpenResource', async () => {
    const bytes = await createSampleArchive()
    const opened: ViewerResource[] = []
    const rootRef = createRef<HTMLDivElement>()

    render(
      <ArchiveViewer
        ref={rootRef}
        data-testid="archive-root"
        source={{ kind: 'bytes', bytes }}
        name="bundle.zip"
        onOpenResource={(child) => {
          opened.push(child)
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    // Standalone root outputs data-kumi-scope without KumiProvider and forwards ref.
    expect(rootRef.current).toBe(screen.getByTestId('archive-root'))
    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(true)

    // Depth 1 expanded by default -> docs/guide.md visible, docs/nested collapsed so notes.txt hidden.
    expect(screen.getByText('guide.md')).toBeTruthy()
    expect(screen.queryByText('notes.txt')).toBeNull()

    // Expand nested folder -> notes.txt appears
    fireEvent.click(screen.getByRole('button', { name: /nested/i }))
    expect(screen.getByText('notes.txt')).toBeTruthy()

    // Click notes.txt -> lazily extracts single entry and calls onOpenResource
    fireEvent.click(screen.getByRole('button', { name: /notes\.txt/i }))
    await waitFor(() => {
      expect(opened).toHaveLength(1)
    })

    const child = opened[0]
    expect(child?.name).toBe('notes.txt')
    expect(child?.mimeType).toBe('text/plain')
    expect(child?.source.kind).toBe('bytes')
    if (child?.source.kind === 'bytes') {
      const data =
        child.source.bytes instanceof Uint8Array
          ? child.source.bytes
          : new Uint8Array(child.source.bytes)
      expect(new TextDecoder().decode(data)).toBe('Hello from inside the ZIP archive!')
    }

    // Inline filter isolates manifest.json
    fireEvent.change(screen.getByLabelText('Filter archive entries'), {
      target: { value: 'manifest' }
    })
    expect(screen.getByText('manifest.json')).toBeTruthy()
    expect(screen.queryByText('app.ts')).toBeNull()
  })

  it('opens an extracted archive file end-to-end inside FileViewer using archiveViewerPlugin()', async () => {
    const bytes = await createSampleArchive()
    const registry = createViewerRegistry().use(builtinViewerPlugins()).use(archiveViewerPlugin())

    function HostWorkbench() {
      const [resource, setResource] = useState<ViewerResource>({
        id: 'root-zip',
        name: 'workspace.zip',
        source: { kind: 'bytes', bytes }
      })
      return (
        <FileViewer
          resource={resource}
          registry={registry}
          onOpenResource={(child) => {
            setResource(child)
          }}
        />
      )
    }

    render(<HostWorkbench />)

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    // Expand docs/nested and click notes.txt -> FileViewer seamlessly transitions to built-in TextViewer!
    fireEvent.click(screen.getByRole('button', { name: /nested/i }))
    fireEvent.click(screen.getByRole('button', { name: /notes\.txt/i }))

    await waitFor(() => {
      expect(screen.getByText('Hello from inside the ZIP archive!')).toBeTruthy()
    })
  })

  it('shows inline error alert when clicking an entry that exceeds maxEntryExtractBytes', async () => {
    const storedZip = await buildZipArchive([['oversized.txt', 'B'.repeat(4_096), { level: 0 }]])

    render(
      <ArchiveViewer
        source={{ kind: 'bytes', bytes: storedZip }}
        name="limited.zip"
        maxEntryExtractBytes={512}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('oversized.txt')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /oversized\.txt/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/single-file extraction limit/i)
    })
  })

  it('extracts the last matching entry for duplicate ZIP entry paths consistently with readArchiveIndex', async () => {
    const writer = new Uint8ArrayWriter()
    const zip = new ZipWriter(writer, { useWebWorkers: false })
    await zip.add('dup.txt', new TextReader('first version'), { useWebWorkers: false })
    await zip.add('alt.txt', new TextReader('second version'), { useWebWorkers: false })
    await zip.close()
    const bytes = new Uint8Array(await writer.getData())

    // ZipWriter enforces unique names; rename same-length "alt.txt" -> "dup.txt" in local + central headers.
    const oldName = new TextEncoder().encode('alt.txt')
    const newName = new TextEncoder().encode('dup.txt')
    for (let i = 0; i <= bytes.length - oldName.length; i += 1) {
      let matched = true
      for (let j = 0; j < oldName.length; j += 1) {
        if (bytes[i + j] !== oldName[j]) {
          matched = false
          break
        }
      }
      if (matched) {
        bytes.set(newName, i)
        i += oldName.length - 1
      }
    }

    const index = await readArchiveIndex(bytes)
    expect(index.totalFiles).toBe(1)
    expect(index.totalUncompressedBytes).toBe('second version'.length)
    const treeNode = index.tree.find((item) => item.path === 'dup.txt')
    expect(treeNode).toBeDefined()
    const extracted = await extractArchiveEntry(bytes, 'dup.txt')
    expect(new TextDecoder().decode(extracted.bytes)).toBe('second version')
    expect(treeNode?.uncompressedSize).toBe('second version'.length)
  })

  it('resets extractingPath and cancels stale extraction when switching archives (P1-8)', async () => {
    const archiveA = await buildZipArchive([['shared.txt', 'from archive A']])
    const archiveB = await buildZipArchive([['shared.txt', 'from archive B']])
    const opened: ViewerResource[] = []

    const { rerender } = render(
      <ArchiveViewer
        source={{ kind: 'bytes', bytes: archiveA }}
        name="a.zip"
        onOpenResource={(child) => {
          opened.push(child)
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('shared.txt')).toBeTruthy()
    })

    // Click shared.txt in archive A and immediately switch to archive B before extraction completes.
    fireEvent.click(screen.getByRole('button', { name: /shared\.txt/i }))
    rerender(
      <ArchiveViewer
        source={{ kind: 'bytes', bytes: archiveB }}
        name="b.zip"
        onOpenResource={(child) => {
          opened.push(child)
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Archive contents of b.zip')).toBeTruthy()
    })

    // Button for shared.txt in archive B must NOT remain stuck in "Extracting..." / disabled state.
    const btnB = screen.getByRole('button', { name: /shared\.txt/i }) as HTMLButtonElement
    expect(btnB.disabled).toBe(false)
    expect(btnB.textContent).not.toContain('Extracting...')

    // Clicking shared.txt in archive B extracts archive B's contents cleanly.
    fireEvent.click(btnB)
    await waitFor(() => {
      expect(opened).toHaveLength(1)
      expect(opened[0]?.meta?.archiveName).toBe('b.zip')
    })
  })

  it('supports roving-tabindex keyboard tree navigation, clears inline filter when Find opens, ignores defaultExpandedDepth prop changes, and delays download URL revoke by 10s', async () => {
    const bytes = await createSampleArchive()
    const source = { kind: 'bytes' as const, bytes }

    const { container, rerender } = render(
      <ArchiveViewer source={source} name="kb.zip" defaultExpandedDepth={1} />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    const getRowButtons = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('.kumi-archive-row-btn'))

    // Only the first visible row has tabIndex=0 initially (roving tabindex).
    const initialButtons = getRowButtons()
    expect(initialButtons[0]?.tabIndex).toBe(0)
    expect(initialButtons.slice(1).every((btn) => btn.tabIndex === -1)).toBe(true)

    // Visible order at depth 1: docs (expanded), docs/nested (collapsed), docs/guide.md, src (expanded), src/app.ts, manifest.json.
    const docsBtn = initialButtons[0]
    expect(docsBtn).toBeDefined()
    if (docsBtn) {
      docsBtn.focus()
      // ArrowRight on expanded folder moves focus to its first child (nested).
      fireEvent.keyDown(docsBtn, { key: 'ArrowRight' })
    }
    expect(document.activeElement?.textContent).toContain('nested')

    // ArrowRight on collapsed nested folder expands it, revealing notes.txt.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(screen.getByText('notes.txt')).toBeTruthy()

    // ArrowRight again enters child notes.txt; ArrowLeft returns to parent nested; ArrowLeft again collapses nested.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(document.activeElement?.textContent).toContain('notes.txt')
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    }
    expect(document.activeElement?.textContent).toContain('nested')
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    }
    expect(screen.queryByText('notes.txt')).toBeNull()

    // End jumps to manifest.json, Home jumps back to docs.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'End' })
    }
    expect(document.activeElement?.textContent).toContain('manifest.json')
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'Home' })
    }
    expect(document.activeElement?.textContent).toContain('docs')

    // Typing into inline filter then opening Find clears stale filterText so all entries remain visible!
    fireEvent.change(screen.getByLabelText('Filter archive entries'), {
      target: { value: 'manifest' }
    })
    expect(screen.queryByText('app.ts')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    expect(screen.getByText('app.ts')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close find' }))
    expect(screen.getByText('app.ts')).toBeTruthy()

    // Changing defaultExpandedDepth does NOT re-parse or wipe current expanded state.
    const docsItem = container.querySelector('[data-path="docs"]')
    expect(docsItem?.getAttribute('aria-expanded')).toBe('true')
    rerender(<ArchiveViewer source={source} name="kb.zip" defaultExpandedDepth={0} />)
    expect(container.querySelector('[data-path="docs"]')?.getAttribute('aria-expanded')).toBe(
      'true'
    )

    // Download schedules URL.revokeObjectURL after 10_000ms (not 1000ms).
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-archive-dl')
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    fireEvent.click(screen.getByRole('button', { name: /manifest\.json/i }))
    const downloadBtn = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(downloadBtn)
    expect(createUrlSpy).toHaveBeenCalled()
    expect(anchorClickSpy).toHaveBeenCalled()
    const revokeCall = setTimeoutSpy.mock.calls.find((call) => call[1] === 10_000)
    expect(revokeCall).toBeDefined()
    expect(revokeUrlSpy).not.toHaveBeenCalled()
  })
})
