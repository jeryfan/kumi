// Unit and integration tests for ArchiveViewer, archiveViewerPlugin, directory tree, lazy extraction, A11y, labels, and ZIP security.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  builtinViewerPlugins,
  createViewerRegistry,
  FileViewer,
  type ViewerResource,
  type ViewerStatus
} from '../viewer/index.js'
import {
  ArchiveError,
  ArchiveViewer,
  archiveViewerPlugin,
  DEFAULT_ARCHIVE_VIEWER_LABELS,
  extractArchiveEntry,
  readArchiveIndex,
  validateArchiveEntryPath
} from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface ZipTestEntryOptions {
  readonly level?: number
  readonly password?: string
}

async function buildZipArchive(
  entries: ReadonlyArray<readonly [path: string, content: string, options?: ZipTestEntryOptions]>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new Uint8ArrayWriter()
  const zip = new ZipWriter(writer, { useWebWorkers: false })
  for (const [path, content, options] of entries) {
    await zip.add(path, new TextReader(content), {
      useWebWorkers: false,
      level: options?.level,
      password: options?.password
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

  it('wraps corrupt, invalid-header, truncated, and empty buffers in ArchiveError(INVALID_ARCHIVE) while preserving AbortError', async () => {
    const invalidHeader = new TextEncoder().encode('not-a-real-zip-archive')
    const truncatedPk = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00])
    const emptyBytes = new Uint8Array(0)

    await expect(readArchiveIndex(invalidHeader)).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )
    await expect(readArchiveIndex(truncatedPk)).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )
    await expect(readArchiveIndex(emptyBytes)).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )
    await expect(extractArchiveEntry(invalidHeader, 'a.txt')).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )
    await expect(extractArchiveEntry(emptyBytes, 'a.txt')).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )

    // Valid central directory with corrupted deflate payload wraps decompression errors in INVALID_ARCHIVE.
    const validZip = await buildZipArchive([
      ['data.txt', 'The quick brown fox jumps over the lazy dog. '.repeat(50), { level: 6 }]
    ])
    const corruptedPayload = new Uint8Array(validZip)
    for (let i = 40; i < 60 && i < corruptedPayload.length; i += 1) {
      corruptedPayload[i] = (corruptedPayload[i] ?? 0) ^ 0xff
    }
    await expect(extractArchiveEntry(corruptedPayload, 'data.txt')).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'INVALID_ARCHIVE'
    )

    // Pre-aborted signal re-throws AbortError untouched (not wrapped in ArchiveError).
    const controller = new AbortController()
    controller.abort()
    await expect(readArchiveIndex(validZip, { signal: controller.signal })).rejects.toSatisfy(
      (err: unknown) =>
        !(err instanceof ArchiveError) && err instanceof Error && err.name === 'AbortError'
    )
    await expect(
      extractArchiveEntry(validZip, 'data.txt', { signal: controller.signal })
    ).rejects.toSatisfy(
      (err: unknown) =>
        !(err instanceof ArchiveError) && err instanceof Error && err.name === 'AbortError'
    )
  })

  it('indexes encrypted entries and rejects extraction with ArchiveError(ENCRYPTED_ENTRY)', async () => {
    const encryptedZip = await buildZipArchive([
      ['secret.txt', 'top secret content', { password: 'pw' }],
      ['public.txt', 'open text']
    ])

    const index = await readArchiveIndex(encryptedZip)
    const secretNode = index.tree.find((node) => node.path === 'secret.txt')
    const publicNode = index.tree.find((node) => node.path === 'public.txt')

    expect(secretNode?.encrypted).toBe(true)
    expect(publicNode?.encrypted).toBe(false)

    await expect(extractArchiveEntry(encryptedZip, 'secret.txt')).rejects.toSatisfy(
      (err: unknown) => err instanceof ArchiveError && err.code === 'ENCRYPTED_ENTRY'
    )
  })

  it('reads a valid 0-entry ZIP archive cleanly', async () => {
    const emptyZip = await buildZipArchive([])
    const index = await readArchiveIndex(emptyZip)

    expect(index.entries).toHaveLength(0)
    expect(index.tree).toHaveLength(0)
    expect(index.totalFiles).toBe(0)
    expect(index.totalFolders).toBe(0)
    expect(index.totalUncompressedBytes).toBe(0)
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
    fireEvent.click(screen.getByRole('treeitem', { name: /nested/i }))
    expect(screen.getByText('notes.txt')).toBeTruthy()

    // Click notes.txt -> lazily extracts single entry and calls onOpenResource
    fireEvent.click(screen.getByRole('treeitem', { name: /notes\.txt/i }))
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

    // Unified Find bar isolates manifest.json (no redundant inline header search bar)
    expect(screen.queryByRole('searchbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByLabelText('Find...'), {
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
    fireEvent.click(screen.getByRole('treeitem', { name: /nested/i }))
    fireEvent.click(screen.getByRole('treeitem', { name: /notes\.txt/i }))

    await waitFor(() => {
      expect(screen.getByText('Hello from inside the ZIP archive!')).toBeTruthy()
    })
  })

  it('shows inline error alert when clicking an entry that exceeds maxEntryExtractBytes and dismisses cleanly', async () => {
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

    fireEvent.click(screen.getByRole('treeitem', { name: /oversized\.txt/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/single-file extraction limit/i)
    })

    fireEvent.click(
      screen.getByRole('button', { name: DEFAULT_ARCHIVE_VIEWER_LABELS.dismissError })
    )
    expect(screen.queryByRole('alert')).toBeNull()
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

    // Click shared.txt in archive A: extracting row renders spinner + sr-only label, then switch to archive B before extraction completes.
    const rowA = screen.getByRole('treeitem', { name: /shared\.txt/i })
    fireEvent.click(rowA)
    expect(rowA.hasAttribute('data-extracting')).toBe(true)
    expect(rowA.querySelector('.kumi-archive-spinner')).not.toBeNull()
    expect(rowA.querySelector('.kumi-sr-only')?.textContent).toBe(
      DEFAULT_ARCHIVE_VIEWER_LABELS.extracting
    )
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

    // Row for shared.txt in archive B must NOT remain stuck in extracting / disabled state.
    const rowB = screen.getByRole('treeitem', { name: /shared\.txt/i })
    expect(rowB.getAttribute('aria-disabled')).toBeNull()
    expect(rowB.getAttribute('aria-busy')).toBeNull()
    expect(rowB.querySelector('.kumi-archive-spinner')).toBeNull()
    expect(rowB.textContent).not.toContain('Extracting...')

    // Clicking shared.txt in archive B extracts archive B's contents cleanly.
    fireEvent.click(rowB)
    await waitFor(() => {
      expect(opened).toHaveLength(1)
      expect(opened[0]?.meta?.archiveName).toBe('b.zip')
    })
  })

  it('supports roving-tabindex keyboard tree navigation, Enter/Space activation, restores tree when Find closes, ignores defaultExpandedDepth prop changes, and delays download URL revoke by 10s', async () => {
    const bytes = await createSampleArchive()
    const source = { kind: 'bytes' as const, bytes }

    const { container, rerender } = render(
      <ArchiveViewer source={source} name="kb.zip" defaultExpandedDepth={1} />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    const getTreeItems = () =>
      Array.from(container.querySelectorAll<HTMLDivElement>('[role="treeitem"]'))

    // Only the first visible row has tabIndex=0 initially (roving tabindex).
    const initialRows = getTreeItems()
    expect(initialRows[0]?.tabIndex).toBe(0)
    expect(initialRows.slice(1).every((row) => row.tabIndex === -1)).toBe(true)

    // Visible order at depth 1: docs (expanded), docs/nested (collapsed), docs/guide.md, src (expanded), src/app.ts, manifest.json.
    const docsRow = initialRows[0]
    expect(docsRow).toBeDefined()
    if (docsRow) {
      docsRow.focus()
      // ArrowRight on expanded folder moves focus to its first child (nested).
      fireEvent.keyDown(docsRow, { key: 'ArrowRight' })
    }
    expect(document.activeElement?.textContent).toContain('nested')

    // ArrowRight on collapsed nested folder expands it, revealing notes.txt.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(screen.getByText('notes.txt')).toBeTruthy()

    // ArrowRight again enters child notes.txt; ArrowLeft returns to parent nested; Space collapses nested; Enter re-expands it.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(document.activeElement?.textContent).toContain('notes.txt')
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    }
    expect(document.activeElement?.textContent).toContain('nested')
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: ' ' })
    }
    expect(screen.queryByText('notes.txt')).toBeNull()
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'Enter' })
    }
    expect(screen.getByText('notes.txt')).toBeTruthy()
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

    // Opening Find renders a single search input; filtering isolates matches and closing Find restores all entries!
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    expect(screen.getAllByRole('searchbox')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Find...'), {
      target: { value: 'manifest' }
    })
    expect(screen.queryByText('app.ts')).toBeNull()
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

    // Activate manifest.json via Enter keyboard key -> opens inspector with Download button.
    const manifestRow = screen.getByRole('treeitem', { name: /manifest\.json/i })
    manifestRow.focus()
    fireEvent.keyDown(manifestRow, { key: 'Enter' })

    const downloadBtn = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(downloadBtn)
    expect(createUrlSpy).toHaveBeenCalled()
    expect(anchorClickSpy).toHaveBeenCalled()
    const revokeCall = setTimeoutSpy.mock.calls.find((call) => call[1] === 10_000)
    expect(revokeCall).toBeDefined()
    expect(revokeUrlSpy).not.toHaveBeenCalled()
  })

  it('satisfies ARIA tree accessibility: no nested interactive elements inside treeitem, and accurate aria-level, aria-setsize, aria-posinset, and aria-expanded', async () => {
    const bytes = await createSampleArchive()
    const { container } = render(
      <ArchiveViewer source={{ kind: 'bytes', bytes }} name="a11y.zip" defaultExpandedDepth={1} />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    const treeItems = Array.from(container.querySelectorAll<HTMLElement>('[role="treeitem"]'))
    expect(treeItems.length).toBe(6)

    // No nested buttons, links, inputs, or focusable elements inside any role="treeitem".
    for (const item of treeItems) {
      expect(item.querySelector('button, a, input, select, textarea, [tabindex]')).toBeNull()
    }

    const attrs = (path: string) => {
      const el = container.querySelector<HTMLElement>(`[role="treeitem"][data-path="${path}"]`)
      return {
        level: el?.getAttribute('aria-level'),
        posinset: el?.getAttribute('aria-posinset'),
        setsize: el?.getAttribute('aria-setsize'),
        expanded: el?.getAttribute('aria-expanded')
      }
    }

    // Root siblings: docs (1/3), src (2/3), manifest.json (3/3)
    expect(attrs('docs')).toEqual({ level: '1', posinset: '1', setsize: '3', expanded: 'true' })
    expect(attrs('src')).toEqual({ level: '1', posinset: '2', setsize: '3', expanded: 'true' })
    expect(attrs('manifest.json')).toEqual({
      level: '1',
      posinset: '3',
      setsize: '3',
      expanded: null
    })

    // docs children: nested (1/2), guide.md (2/2)
    expect(attrs('docs/nested')).toEqual({
      level: '2',
      posinset: '1',
      setsize: '2',
      expanded: 'false'
    })
    expect(attrs('docs/guide.md')).toEqual({
      level: '2',
      posinset: '2',
      setsize: '2',
      expanded: null
    })

    // src children: app.ts (1/1)
    expect(attrs('src/app.ts')).toEqual({
      level: '2',
      posinset: '1',
      setsize: '1',
      expanded: null
    })

    // Expanding docs/nested exposes level 3 child with posinset 1, setsize 1.
    fireEvent.click(screen.getByRole('treeitem', { name: /nested/i }))
    expect(attrs('docs/nested')).toEqual({
      level: '2',
      posinset: '1',
      setsize: '2',
      expanded: 'true'
    })
    expect(attrs('docs/nested/notes.txt')).toEqual({
      level: '3',
      posinset: '1',
      setsize: '1',
      expanded: null
    })

    // Filtering recomputes visible sibling setsize/posinset accurately without gaps.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByLabelText('Find...'), {
      target: { value: 'notes.txt' }
    })
    expect(attrs('docs')).toEqual({ level: '1', posinset: '1', setsize: '1', expanded: 'true' })
    expect(attrs('docs/nested')).toEqual({
      level: '2',
      posinset: '1',
      setsize: '1',
      expanded: 'true'
    })
    expect(attrs('docs/nested/notes.txt')).toEqual({
      level: '3',
      posinset: '1',
      setsize: '1',
      expanded: null
    })
  })

  it('surfaces typed ArchiveError(INVALID_ARCHIVE) on corrupt ZIP via onStatusChange and renderError', async () => {
    const statuses: Array<{ readonly status: ViewerStatus; readonly error?: Error }> = []
    const corruptBytes = new TextEncoder().encode('corrupted-zip-data-header')

    render(
      <ArchiveViewer
        source={{ kind: 'bytes', bytes: corruptBytes }}
        name="corrupt.zip"
        onStatusChange={(status, error) => {
          statuses.push({ status, error })
        }}
        renderError={(error) => (
          <div role="alert" data-testid="custom-archive-error">
            {error instanceof ArchiveError ? `${error.code}:${error.message}` : error.message}
          </div>
        )}
      />
    )

    const alert = await screen.findByTestId('custom-archive-error')
    expect(alert.textContent).toContain('INVALID_ARCHIVE:')

    const errorEvent = statuses.find((entry) => entry.status === 'error')
    expect(errorEvent?.error).toBeInstanceOf(ArchiveError)
    if (errorEvent?.error instanceof ArchiveError) {
      expect(errorEvent.error.code).toBe('INVALID_ARCHIVE')
    }
  })

  it('displays encrypted entry badge and surfaces inline error alert when clicking an encrypted entry', async () => {
    const encryptedZip = await buildZipArchive([
      ['secret.txt', 'hidden payload', { password: 'secret-password' }],
      ['readme.txt', 'public payload']
    ])

    const { container } = render(
      <ArchiveViewer source={{ kind: 'bytes', bytes: encryptedZip }} name="locked.zip" />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    const secretRow = container.querySelector<HTMLElement>('[data-path="secret.txt"]')
    const publicRow = container.querySelector<HTMLElement>('[data-path="readme.txt"]')
    expect(secretRow?.querySelector('[data-slot="archive-badge"]')?.getAttribute('title')).toBe(
      DEFAULT_ARCHIVE_VIEWER_LABELS.encryptedEntry
    )
    expect(secretRow?.textContent).toContain(DEFAULT_ARCHIVE_VIEWER_LABELS.encryptedEntry)
    expect(publicRow?.querySelector('[data-slot="archive-badge"]')).toBeNull()

    // Clicking encrypted file surfaces inline alert instead of crashing.
    if (secretRow) {
      fireEvent.click(secretRow)
    }
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/password-protected/i)
    })
  })

  it('renders empty archive state for valid 0-entry ZIP and no-matches state for unmatched filter', async () => {
    const emptyZip = await buildZipArchive([])

    const { rerender } = render(
      <ArchiveViewer source={{ kind: 'bytes', bytes: emptyZip }} name="empty.zip" />
    )

    await waitFor(() => {
      expect(screen.getByText(DEFAULT_ARCHIVE_VIEWER_LABELS.emptyArchive)).toBeTruthy()
    })
    expect(screen.getByText('0 files · 0 B')).toBeTruthy()

    const sampleBytes = await createSampleArchive()
    rerender(<ArchiveViewer source={{ kind: 'bytes', bytes: sampleBytes }} name="sample.zip" />)

    await waitFor(() => {
      expect(screen.getByText('manifest.json')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByLabelText('Find...'), {
      target: { value: 'no-such-file-xyz' }
    })
    expect(screen.getByText(DEFAULT_ARCHIVE_VIEWER_LABELS.noMatches)).toBeTruthy()
  })

  it('strips default .kumi-* classes and data-kumi-scope when unstyled={true} while keeping ARIA semantics and interactions', async () => {
    const bytes = await createSampleArchive()

    const { container } = render(
      <ArchiveViewer
        unstyled
        data-testid="unstyled-archive"
        source={{ kind: 'bytes', bytes }}
        name="plain.zip"
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    expect(screen.getByTestId('unstyled-archive').hasAttribute('data-kumi-scope')).toBe(false)
    const kumiClassNodes = Array.from(container.querySelectorAll('[class]')).filter((el) =>
      /\bkumi-/.test(el.className)
    )
    expect(kumiClassNodes).toHaveLength(0)

    // Tree interactions still function normally when unstyled.
    fireEvent.click(screen.getByRole('treeitem', { name: /nested/i }))
    expect(screen.getByText('notes.txt')).toBeTruthy()
  })

  it('applies custom ArchiveViewerLabels and FileViewerLabels overrides in both standalone viewer and archiveViewerPlugin', async () => {
    const encryptedZip = await buildZipArchive([
      ['vault/secret.txt', 'classified', { password: 'pw' }],
      ['public.txt', 'hello']
    ])

    const { container } = render(
      <ArchiveViewer
        source={{ kind: 'bytes', bytes: encryptedZip }}
        name="custom.zip"
        labels={{
          summary: (files, folders, size) => `FILES=${files}|FOLDERS=${folders}|SIZE=${size}`,
          filterLabel: 'Search ZIP entries',
          filterPlaceholder: 'Type path...',
          dismissError: 'Close alert',
          treeLabel: (archiveName) => `Tree for ${archiveName}`,
          noMatches: 'Nothing found here',
          emptyArchive: 'Zero entries',
          encryptedEntry: 'Locked file',
          extracting: 'Unpacking...',
          download: 'Save file'
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree', { name: 'Tree for custom.zip' })).toBeTruthy()
    })

    expect(screen.getByText(/FILES=2\|FOLDERS=1\|SIZE=/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Search ZIP entries' }))
    const filterInput = screen.getByLabelText('Type path...')
    expect(filterInput.getAttribute('placeholder')).toBe('Type path...')

    // Custom encrypted badge label
    const secretBadge = container.querySelector(
      '[data-path="vault/secret.txt"] [data-slot="archive-badge"]'
    )
    expect(secretBadge?.getAttribute('title')).toBe('Locked file')

    // Trigger encrypted extraction error -> custom dismissError label
    fireEvent.click(screen.getByRole('treeitem', { name: /secret\.txt/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close alert' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close alert' }))

    // Select public.txt -> inspector download button uses overridden FileViewerLabels.download
    fireEvent.click(screen.getByRole('treeitem', { name: /public\.txt/i }))
    expect(await screen.findByRole('button', { name: 'Save file' })).toBeTruthy()

    // Filter with no matches -> custom noMatches label
    fireEvent.change(filterInput, { target: { value: 'missing-entry' } })
    expect(screen.getByText('Nothing found here')).toBeTruthy()

    // Also verify archiveViewerPlugin({ labels }) overrides on an empty ZIP
    cleanup()
    const emptyZip = await buildZipArchive([])
    const registry = createViewerRegistry().use(
      archiveViewerPlugin({
        labels: {
          emptyArchive: 'Plugin empty archive message',
          treeLabel: (archiveName) => `Plugin tree: ${archiveName}`
        }
      })
    )
    render(
      <FileViewer
        resource={{ name: 'plugin-empty.zip', source: { kind: 'bytes', bytes: emptyZip } }}
        registry={registry}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree', { name: 'Plugin tree: plugin-empty.zip' })).toBeTruthy()
    })
    expect(screen.getByText('Plugin empty archive message')).toBeTruthy()
  })

  it('toggles fullscreen modal via toolbar button and closes via Escape key and Exit fullscreen button', async () => {
    const bytes = await createSampleArchive()

    render(<ArchiveViewer source={{ kind: 'bytes', bytes }} name="fullscreen.zip" />)

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    // Enter fullscreen
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeTruthy()
    expect(dialog.querySelector('[data-slot="archive-fullscreen-header"]')).toBeTruthy()
    expect(dialog.querySelector('[role="tree"]')).toBeTruthy()

    // Close fullscreen with Escape key
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(screen.getByRole('tree')).toBeTruthy()

    // Re-enter fullscreen and close via Exit fullscreen button
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('reverses ArrowLeft/ArrowRight expand and collapse behavior when dir="rtl"', async () => {
    const bytes = await createSampleArchive()

    const { container } = render(
      <div dir="rtl">
        <ArchiveViewer source={{ kind: 'bytes', bytes }} name="rtl.zip" defaultExpandedDepth={1} />
      </div>
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    const docsRow = container.querySelector<HTMLElement>('[role="treeitem"][data-path="docs"]')
    expect(docsRow).toBeTruthy()
    if (docsRow) {
      docsRow.focus()
      // In RTL, ArrowLeft on expanded folder moves into its first child (nested).
      fireEvent.keyDown(docsRow, { key: 'ArrowLeft' })
    }
    expect(document.activeElement?.getAttribute('data-path')).toBe('docs/nested')
    expect(screen.queryByText('notes.txt')).toBeNull()

    // In RTL, ArrowLeft on collapsed nested folder expands it.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    }
    expect(screen.getByText('notes.txt')).toBeTruthy()

    // ArrowLeft again moves focus into child notes.txt.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    }
    expect(document.activeElement?.getAttribute('data-path')).toBe('docs/nested/notes.txt')

    // In RTL, ArrowRight on child returns focus to parent nested.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(document.activeElement?.getAttribute('data-path')).toBe('docs/nested')

    // In RTL, ArrowRight on expanded nested folder collapses it.
    if (document.activeElement) {
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    }
    expect(screen.queryByText('notes.txt')).toBeNull()
  })

  it('steps through Find matches with Next/Previous controls and respects case sensitivity', async () => {
    const bytes = await buildZipArchive([
      ['Alpha.txt', '1'],
      ['alpha-two.txt', '2'],
      ['sub/ALPHA-three.txt', '3'],
      ['other.txt', '4']
    ])

    const { container } = render(
      <ArchiveViewer source={{ kind: 'bytes', bytes }} name="find.zip" />
    )

    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByLabelText('Find...')
    fireEvent.change(findInput, { target: { value: 'alpha' } })

    const getFindCount = () => container.querySelector('[data-slot="find-count"]')?.textContent
    const getActivePath = () =>
      container.querySelector('[data-find-active]')?.getAttribute('data-path')

    // Case-insensitive by default: matches sub/ALPHA-three.txt, Alpha.txt, alpha-two.txt (3 matches).
    await waitFor(() => {
      expect(getFindCount()).toBe('1 / 3')
    })
    const firstActive = getActivePath()
    expect(firstActive).toBeTruthy()

    const nextBtn = screen.getByRole('button', { name: 'Next match' })
    const prevBtn = screen.getByRole('button', { name: 'Previous match' })

    fireEvent.click(nextBtn)
    await waitFor(() => {
      expect(getFindCount()).toBe('2 / 3')
    })
    const secondActive = getActivePath()
    expect(secondActive).not.toBe(firstActive)

    fireEvent.click(nextBtn)
    await waitFor(() => {
      expect(getFindCount()).toBe('3 / 3')
    })
    const thirdActive = getActivePath()
    expect(thirdActive).not.toBe(secondActive)

    // Next wraps around to 1 / 3; Previous wraps back to 3 / 3.
    fireEvent.click(nextBtn)
    await waitFor(() => {
      expect(getFindCount()).toBe('1 / 3')
    })
    expect(getActivePath()).toBe(firstActive)

    fireEvent.click(prevBtn)
    await waitFor(() => {
      expect(getFindCount()).toBe('3 / 3')
    })
    expect(getActivePath()).toBe(thirdActive)

    // Enable Match case -> only lowercase "alpha-two.txt" matches "alpha".
    const matchCaseBtn = screen.getByRole('button', { name: 'Match case' })
    fireEvent.click(matchCaseBtn)
    await waitFor(() => {
      expect(getFindCount()).toBe('1 / 1')
    })
    expect(getActivePath()).toBe('alpha-two.txt')
  })

  it('forces application/octet-stream MIME and sanitizes BiDi/control chars in download filenames (P1-3)', async () => {
    const zipBytes = await buildZipArchive([
      ['evil\u202Efdp.html', '<html><script>alert(1)</script></html>'],
      ['\u202A\u2066\u0007.svg', '<svg onload="alert(1)"/>']
    ])

    const createdBlobs: Blob[] = []
    const downloadedNames: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      if (obj instanceof Blob) {
        createdBlobs.push(obj)
      }
      return `blob:kumi-archive-safe-${createdBlobs.length}`
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedNames.push(this.download)
    })

    render(<ArchiveViewer source={{ kind: 'bytes', bytes: zipBytes }} name="untrusted.zip" />)

    const htmlRow = await screen.findByRole('treeitem', { name: /evil/i })
    fireEvent.click(htmlRow)
    const downloadBtn = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(downloadBtn)

    expect(createdBlobs[0]?.type).toBe('application/octet-stream')
    expect(downloadedNames[0]).toBe('evilfdp.html')
    expect(downloadedNames[0]).not.toContain('\u202E')

    // Entry whose filename contains only BiDi/control characters before extension strips them cleanly
    const svgRow = screen.getByRole('treeitem', { name: /\.svg/i })
    fireEvent.click(svgRow)
    await waitFor(() => {
      expect(document.querySelector('.kumi-archive-inspector-path')?.textContent).toContain('.svg')
    })
    const downloadBtn2 = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(downloadBtn2)

    expect(createdBlobs[1]?.type).toBe('application/octet-stream')
    expect(downloadedNames[1]).toBe('.svg')

    // Entry whose sanitized name collapses to empty / "." falls back to "download".
    const dotZip = await buildZipArchive([['\u202E\u0007.', 'payload']])
    cleanup()
    render(<ArchiveViewer source={{ kind: 'bytes', bytes: dotZip }} name="dot.zip" />)
    const dotRow = await screen.findByRole('treeitem')
    fireEvent.click(dotRow)
    const downloadBtn3 = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(downloadBtn3)
    expect(createdBlobs[2]?.type).toBe('application/octet-stream')
    expect(downloadedNames[2]).toBe('download')
  })
})
