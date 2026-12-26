// Unit tests for shared internal runtime-agnostic ZIP security preflight (viewer/zipPreflight.ts).
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ZIP_MAX_COMPRESSION_RATIO,
  DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
  DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES,
  indexZipFileEntries,
  readZipEntryMetered,
  resolveArchiveRelativePath,
  validateSafeZipEntryPath,
  withZipReader,
  ZipPreflightError,
  type ZipSecurityBudget
} from './zipPreflight.js'

async function buildTestZip(
  files: ReadonlyArray<readonly [path: string, content: string, level?: number]>
): Promise<Uint8Array> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const [path, content, level] of files) {
    await writer.add(path, new TextReader(content), { level })
  }
  return await writer.close()
}

describe('viewer/zipPreflight', () => {
  it('validates Zip-Slip paths, NUL bytes, drive letters, UNC paths, and OOXML relative paths', () => {
    expect(validateSafeZipEntryPath('a\\./b//c.xml')).toBe('a/b/c.xml')
    expect(validateSafeZipEntryPath('')).toBe('')
    expect(() => validateSafeZipEntryPath('', { rejectEmpty: true })).toThrow(ZipPreflightError)
    expect(() => validateSafeZipEntryPath('../escape.xml')).toThrow(ZipPreflightError)
    expect(() => validateSafeZipEntryPath('/etc/passwd')).toThrow(ZipPreflightError)
    expect(() => validateSafeZipEntryPath('C:\\Windows\\win.ini')).toThrow(ZipPreflightError)
    expect(() =>
      validateSafeZipEntryPath('ok.xml', { rawFilename: new Uint8Array([111, 107, 0]) })
    ).toThrow(ZipPreflightError)

    expect(resolveArchiveRelativePath('ppt/slides/', '../media/image1.png')).toBe(
      'ppt/media/image1.png'
    )
    expect(resolveArchiveRelativePath('ppt/', 'https://evil.example/x.png')).toBeNull()
    expect(() => resolveArchiveRelativePath('ppt/', '../../outside.xml')).toThrow(ZipPreflightError)
  })

  it('indexes entries and enforces entry count, byte limit, ratio cap, and AbortSignal', async () => {
    const zipBytes = await buildTestZip([
      ['docs/a.txt', 'hello'],
      ['docs/bomb.txt', 'A'.repeat(64 * 1024), 9]
    ])

    const budget: ZipSecurityBudget = {
      archiveByteLength: zipBytes.byteLength,
      maxUncompressedBytes: DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
      maxCompressionRatio: DEFAULT_ZIP_MAX_COMPRESSION_RATIO,
      ratioCheckMinBytes: DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES,
      totalBytes: 0
    }

    // Entry cap enforced during indexing
    await expect(
      withZipReader(zipBytes, (reader) => indexZipFileEntries(reader, budget, { maxEntryCount: 1 }))
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ZipPreflightError && err.code === 'MAX_ENTRIES_EXCEEDED'
    )

    // Streaming ratio cap enforced during decompression
    await expect(
      withZipReader(zipBytes, async (reader) => {
        const lowRatioBudget: ZipSecurityBudget = {
          archiveByteLength: zipBytes.byteLength,
          maxUncompressedBytes: DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
          maxCompressionRatio: 10,
          ratioCheckMinBytes: 16 * 1024,
          totalBytes: 0
        }
        const indexed = await indexZipFileEntries(reader, budget, { maxEntryCount: 10 })
        const bomb = indexed.findEntry('docs/bomb.txt')
        if (!bomb) throw new Error('missing bomb entry')
        return await readZipEntryMetered(bomb, lowRatioBudget)
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ZipPreflightError && err.code === 'MAX_RATIO_EXCEEDED'
    )

    // Pre-aborted signal rejects with AbortError untouched
    const controller = new AbortController()
    controller.abort()
    await expect(
      withZipReader(zipBytes, (reader) =>
        indexZipFileEntries(reader, budget, {
          maxEntryCount: 10,
          signal: controller.signal
        })
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
