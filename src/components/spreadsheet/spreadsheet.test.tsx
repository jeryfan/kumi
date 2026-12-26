// Unit and integration tests for SpreadsheetViewer, spreadsheetViewerPlugin, parseSpreadsheet, and createSpreadsheetWorkerHandler (never imports worker.ts).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { XmlParseError } from '../viewer/xml.js'
import {
  columnIndexToLabel,
  createSheetLookup,
  createSpreadsheetWorkerHandler,
  parseDelimitedSpreadsheet,
  parseSpreadsheet,
  parseXlsx,
  SpreadsheetParseError,
  SpreadsheetViewer,
  spreadsheetViewerPlugin,
  type SpreadsheetWorkerRequest,
  type SpreadsheetWorkerResponse
} from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function buildZipArchive(
  entries: ReadonlyArray<readonly [path: string, content: string]>,
  options?: { level?: number }
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new Uint8ArrayWriter()
  const zip = new ZipWriter(writer, { useWebWorkers: false })
  for (const [path, content] of entries) {
    await zip.add(path, new TextReader(content), {
      useWebWorkers: false,
      ...(options?.level !== undefined ? { level: options.level } : {})
    })
  }
  await zip.close()
  return writer.getData()
}

async function createSampleXlsx(): Promise<Uint8Array<ArrayBuffer>> {
  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
    <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <sheets>
        <sheet name="Summary" sheetId="1" r:id="rId1"/>
        <sheet name="Details" sheetId="2" r:id="rId2"/>
      </sheets>
    </workbook>`

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
    </Relationships>`

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
    <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <si><t>Product</t></si>
      <si><t>Active</t></si>
      <si><r><t>Kumi </t></r><r><t>Grid</t></r></si>
    </sst>`

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="A1" t="s"><v>0</v></c>
          <c r="B1" t="s"><v>1</v></c>
          <c r="C1" t="inlineStr"><is><t>Revenue</t></is></c>
        </row>
        <row r="2">
          <c r="A2" t="s"><v>2</v></c>
          <c r="B2" t="b"><v>1</v></c>
          <c r="C2"><f>SUM(100,250)</f><v>350</v></c>
          <c r="AA2" t="str"><v>FarColumn</v></c>
        </row>
      </sheetData>
    </worksheet>`

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="A1" t="inlineStr"><is><t>Region</t></is></c>
          <c r="B1" t="inlineStr"><is><t>Units</t></is></c>
        </row>
        <row r="2">
          <c r="A2" t="inlineStr"><is><t>APAC</t></is></c>
          <c r="B2"><v>980</v></c>
        </row>
      </sheetData>
    </worksheet>`

  return buildZipArchive([
    ['xl/workbook.xml', workbookXml],
    ['xl/_rels/workbook.xml.rels', relsXml],
    ['xl/sharedStrings.xml', sharedStringsXml],
    ['xl/worksheets/sheet1.xml', sheet1Xml],
    ['xl/worksheets/sheet2.xml', sheet2Xml]
  ])
}

class MockSpreadsheetWorker {
  terminated = false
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

  postMessage(message: SpreadsheetWorkerRequest, transfer?: Transferable[]): void {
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
    const handler = createSpreadsheetWorkerHandler((response: SpreadsheetWorkerResponse) => {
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

describe('parseSpreadsheet, parseXlsx, and createSpreadsheetWorkerHandler', () => {
  it('parses multi-sheet XLSX with sharedStrings, inlineStr, booleans, formula cached values, and AA refs', async () => {
    const xlsx = await createSampleXlsx()
    const workbook = await parseXlsx(xlsx)

    expect(workbook.format).toBe('xlsx')
    expect(workbook.sheets).toHaveLength(2)
    expect(columnIndexToLabel(0)).toBe('A')
    expect(columnIndexToLabel(25)).toBe('Z')
    expect(columnIndexToLabel(26)).toBe('AA')

    const summary = workbook.sheets[0]
    expect(summary?.name).toBe('Summary')
    expect(summary?.rowCount).toBe(2)
    expect(summary?.colCount).toBe(27)
    expect(summary?.rows[0]?.cells).toEqual([
      [0, 'Product'],
      [1, 'Active'],
      [2, 'Revenue']
    ])
    expect(summary?.rows[1]?.cells).toEqual([
      [0, 'Kumi Grid'],
      [1, 'TRUE'],
      [2, '350'],
      [26, 'FarColumn']
    ])
    expect(summary?.columnWidths).toHaveLength(27)

    const details = workbook.sheets[1]
    expect(details?.name).toBe('Details')
    expect(details?.rows[1]?.cells).toEqual([
      [0, 'APAC'],
      [1, '980']
    ])
  })

  it('parses RFC 4180 CSV and TSV with quoted fields, escaped quotes, and embedded newlines', () => {
    const bomCsv = '\uFEFFName,Score\r\nAlice,99\r\n'
    const bomWorkbook = parseDelimitedSpreadsheet(bomCsv, ',', 'Scores', 'csv')
    expect(bomWorkbook.sheets[0]?.rowCount).toBe(2)
    expect(bomWorkbook.sheets[0]?.rows[0]?.cells).toEqual([
      [0, 'Name'],
      [1, 'Score']
    ])

    // Strict quoted field starting right after delimiter
    const strictCsv = 'Name,Notes,Score\r\n"Alice ""A""","Line 1\nLine 2",99\r\nBob,"a,b",84\n'
    const strictWorkbook = parseDelimitedSpreadsheet(strictCsv, ',', 'Scores', 'csv')
    expect(strictWorkbook.sheets[0]?.rows[1]?.cells).toEqual([
      [0, 'Alice "A"'],
      [1, 'Line 1\nLine 2'],
      [2, '99']
    ])
    expect(strictWorkbook.sheets[0]?.rows[2]?.cells).toEqual([
      [0, 'Bob'],
      [1, 'a,b'],
      [2, '84']
    ])

    const tsv = 'Key\tValue\nalpha\t10\nbeta\t20'
    const tsvWorkbook = parseDelimitedSpreadsheet(tsv, '\t', 'Data', 'tsv')
    expect(tsvWorkbook.format).toBe('tsv')
    expect(tsvWorkbook.sheets[0]?.rows[2]?.cells).toEqual([
      [0, 'beta'],
      [1, '20']
    ])
  })

  it('defends against prototype pollution for __proto__, constructor, and prototype sheet names and cell values', async () => {
    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>
          <sheet name="__proto__" sheetId="1" r:id="rId1"/>
          <sheet name="constructor" sheetId="2" r:id="rId2"/>
          <sheet name="prototype" sheetId="3" r:id="rId3"/>
        </sheets>
      </workbook>`
    const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/>
        <Relationship Id="rId3" Type="worksheet" Target="worksheets/sheet3.xml"/>
      </Relationships>`
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>__proto__</t></is></c>
            <c r="B1" t="inlineStr"><is><t>constructor</t></is></c>
            <c r="C1" t="inlineStr"><is><t>prototype</t></is></c>
          </row>
        </sheetData>
      </worksheet>`

    const xlsx = await buildZipArchive([
      ['xl/workbook.xml', workbookXml],
      ['xl/_rels/workbook.xml.rels', relsXml],
      ['xl/worksheets/sheet1.xml', sheetXml],
      ['xl/worksheets/sheet2.xml', sheetXml],
      ['xl/worksheets/sheet3.xml', sheetXml]
    ])

    const workbook = await parseXlsx(xlsx)
    expect(workbook.sheets.map((s) => s.name)).toEqual(['__proto__', 'constructor', 'prototype'])

    const lookup = createSheetLookup(workbook.sheets)
    expect(Object.getPrototypeOf(lookup)).toBeNull()
    expect(lookup['__proto__']?.name).toBe('__proto__')
    expect(lookup.constructor?.name).toBe('constructor')
    expect(lookup.prototype?.name).toBe('prototype')
    expect(({} as Record<string, unknown>).sheets).toBeUndefined()
  })

  it('rejects ZIP bombs, Zip-Slip paths, and XML DOCTYPE/ENTITY declarations', async () => {
    const bombSheet = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${'Z'.repeat(60_000)}</t></is></c></row></sheetData></worksheet>`
    const bombXlsx = await buildZipArchive([['xl/worksheets/sheet1.xml', bombSheet]])

    await expect(parseXlsx(bombXlsx, { maxUncompressedBytes: 2_048 })).rejects.toThrowError(
      SpreadsheetParseError
    )
    await expect(parseXlsx(bombXlsx, { maxCompressionRatio: 20 })).rejects.toThrowError(
      /compression ratio/i
    )
    await expect(parseXlsx(bombXlsx, { maxEntryCount: 0 })).rejects.toThrowError(/entry count/i)

    const zipSlip = await buildZipArchive([['../../evil.xml', '<worksheet/>']])
    await expect(parseXlsx(zipSlip)).rejects.toThrowError(/path traversal/i)

    const doctypeXlsx = await buildZipArchive([
      [
        'xl/worksheets/sheet1.xml',
        '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><worksheet/>'
      ]
    ])
    await expect(parseXlsx(doctypeXlsx)).rejects.toThrowError(XmlParseError)
  })

  it('processes requests through createSpreadsheetWorkerHandler', async () => {
    const responses: SpreadsheetWorkerResponse[] = []
    const handle = createSpreadsheetWorkerHandler((msg) => {
      responses.push(msg)
    })

    const csvBytes = new TextEncoder().encode('ColA,ColB\n1,2')
    await handle({
      id: 42,
      type: 'parse',
      format: 'csv',
      buffer: csvBytes.slice().buffer
    })

    expect(responses[0]?.type).toBe('result')
    if (responses[0]?.type === 'result') {
      expect(responses[0].id).toBe(42)
      expect(responses[0].workbook.sheets[0]?.rowCount).toBe(2)
    }

    const emptyCheck = await parseSpreadsheet('', { format: 'csv' })
    expect(emptyCheck.sheets[0]?.rowCount).toBe(0)
  })
})

describe('SpreadsheetViewer and spreadsheetViewerPlugin', () => {
  it('renders via injected Worker without neutering caller ArrayBuffer and supports sheet switching', async () => {
    const xlsx = await createSampleXlsx()
    const callerBuffer = xlsx.slice().buffer
    const originalByteLength = callerBuffer.byteLength

    const workers: MockSpreadsheetWorker[] = []
    const workerFactory = () => {
      const worker = new MockSpreadsheetWorker({ autoRespond: true })
      workers.push(worker)
      // Why: Test double implements Worker message/terminate surface consumed by SpreadsheetViewer.
      return worker as unknown as Worker
    }

    const rootRef = createRef<HTMLDivElement>()
    render(
      <SpreadsheetViewer
        ref={rootRef}
        data-testid="sheet-root"
        source={{ kind: 'bytes', bytes: callerBuffer }}
        name="report.xlsx"
        workerSrc={workerFactory}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Kumi Grid')).toBeTruthy()
    })

    expect(rootRef.current).toBe(screen.getByTestId('sheet-root'))
    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(true)

    // Caller ArrayBuffer must never be neutered and must differ from transferred buffer copy.
    expect(callerBuffer.byteLength).toBe(originalByteLength)
    expect(workers[0]?.transferredBuffers[0]).not.toBe(callerBuffer)
    expect(workers[0]?.terminated).toBe(true)

    // Switch sheets using tab bar
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }))
    expect(screen.getByText('APAC')).toBeTruthy()
    expect(screen.getByText('980')).toBeTruthy()
  })

  it('terminates in-flight Worker on rapid source switch and unmount', async () => {
    const xlsx = await createSampleXlsx()
    const workers: MockSpreadsheetWorker[] = []
    const pendingFactory = () => {
      const worker = new MockSpreadsheetWorker({ autoRespond: false })
      workers.push(worker)
      // Why: Test double simulates an in-flight Worker that stays busy until terminated.
      return worker as unknown as Worker
    }

    const { rerender, unmount } = render(
      <SpreadsheetViewer
        source={{ kind: 'bytes', bytes: xlsx }}
        name="a.xlsx"
        workerSrc={pendingFactory}
      />
    )

    await waitFor(() => {
      expect(workers).toHaveLength(1)
    })

    rerender(
      <SpreadsheetViewer
        source={{ kind: 'bytes', bytes: xlsx.slice() }}
        name="b.xlsx"
        workerSrc={pendingFactory}
      />
    )

    await waitFor(() => {
      expect(workers).toHaveLength(2)
    })
    expect(workers[0]?.terminated).toBe(true)

    unmount()
    expect(workers[1]?.terminated).toBe(true)
  })

  it('virtualizes a 5,000-row sheet with small DOM row count and jumps to matching cells on Find', async () => {
    const lines = ['ID,Label,Amount']
    for (let i = 1; i <= 5_000; i += 1) {
      const label = i === 4_000 ? 'NeedleTargetRow' : `RowItem-${i}`
      lines.push(`${i},${label},${i * 10}`)
    }
    const bigCsv = lines.join('\n')

    const registry = createViewerRegistry().use(spreadsheetViewerPlugin())
    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'transactions.csv',
          source: { kind: 'text', text: bigCsv }
        }}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('RowItem-1')).toBeTruthy()
    })

    // Virtualized grid must render only a small window of rows, NOT 5,000 DOM rows.
    const renderedRows = container.querySelectorAll('[data-slot="spreadsheet-row"]')
    expect(renderedRows.length).toBeGreaterThan(5)
    expect(renderedRows.length).toBeLessThan(80)
    expect(screen.getByText('5,001 rows × 3 cols')).toBeTruthy()

    // Find a cell at row 4,001 (header + 4000) -> virtual viewport jumps and renders it!
    fireEvent.click(await screen.findByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByPlaceholderText('Find...')
    fireEvent.change(findInput, { target: { value: 'NeedleTargetRow' } })

    await waitFor(() => {
      const activeCell = container.querySelector('[data-find-active]')
      expect(activeCell?.textContent).toBe('NeedleTargetRow')
      expect(container.querySelector('[data-slot="spreadsheet-formula-value"]')?.textContent).toBe(
        'NeedleTargetRow'
      )
      expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe(
        'B4001'
      )
    })
    expect(screen.getByText('1 / 1')).toBeTruthy()
  })

  it('supports RTL SheetTabBar arrow/Home/End navigation and negative scrollLeft column virtualization', async () => {
    const xlsx = await createSampleXlsx()
    const { container } = render(
      <KumiProvider dir="rtl">
        <SpreadsheetViewer
          source={{ kind: 'bytes', bytes: xlsx }}
          name="rtl.xlsx"
          overscanCols={1}
        />
      </KumiProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Kumi Grid')).toBeTruthy()
    })

    // Far column AA2 is initially outside the virtual horizontal window.
    expect(screen.queryByText('FarColumn')).toBeNull()

    // In RTL browsers, horizontal scrollLeft is negative as the user scrolls toward later columns.
    const viewport = container.querySelector('[data-slot="spreadsheet-viewport"]') as HTMLElement
    viewport.scrollLeft = -2400
    fireEvent.scroll(viewport)

    await waitFor(() => {
      expect(screen.getByText('FarColumn')).toBeTruthy()
    })

    // RTL SheetTabBar navigation: ArrowLeft advances Summary -> Details, Home -> Summary, End -> Details.
    const summaryTab = screen.getByRole('tab', { name: 'Summary' })
    const detailsTab = screen.getByRole('tab', { name: 'Details' })
    expect(summaryTab.getAttribute('tabindex')).toBe('0')
    expect(detailsTab.getAttribute('tabindex')).toBe('-1')

    summaryTab.focus()
    fireEvent.keyDown(summaryTab, { key: 'ArrowLeft' })
    expect(detailsTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(detailsTab)

    fireEvent.keyDown(detailsTab, { key: 'Home' })
    expect(summaryTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(summaryTab)

    fireEvent.keyDown(summaryTab, { key: 'End' })
    expect(detailsTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(detailsTab)
  })

  it('preserves scrollTop when toggling fullscreen mode', async () => {
    const lines = ['ID,Label']
    for (let i = 1; i <= 120; i += 1) {
      lines.push(`${i},Row-${i}`)
    }

    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'text', text: lines.join('\n') }} name="scroll.csv" />
    )

    await waitFor(() => {
      expect(screen.getByText('Row-1')).toBeTruthy()
    })

    const initialViewport = container.querySelector(
      '[data-slot="spreadsheet-viewport"]'
    ) as HTMLElement
    initialViewport.scrollTop = 640
    fireEvent.scroll(initialViewport)

    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    await waitFor(() => {
      const dialog = screen.getByRole('dialog')
      const modalViewport = dialog.querySelector(
        '[data-slot="spreadsheet-viewport"]'
      ) as HTMLElement | null
      expect(modalViewport?.scrollTop).toBe(640)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' }))
    await waitFor(() => {
      const restoredViewport = container.querySelector(
        '[data-slot="spreadsheet-viewport"]'
      ) as HTMLElement | null
      expect(restoredViewport?.scrollTop).toBe(640)
    })
  })

  it('displays active cell ref and syntax-highlighted formula in Formula Bar and moves selection via click and arrow keys', async () => {
    const xlsx = await createSampleXlsx()
    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'bytes', bytes: xlsx }} name="formulas.xlsx" />
    )

    await waitFor(() => {
      expect(screen.getByText('Kumi Grid')).toBeTruthy()
    })

    // Defaults to A1 ("Product").
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A1')
    expect(container.querySelector('[data-slot="spreadsheet-formula-value"]')?.textContent).toBe(
      'Product'
    )

    // Clicking formula cell C2 displays cached value 350 in grid and syntax-tokenized =SUM(100,250) in Formula Bar.
    const cellC2 = container.querySelector('[data-cell-ref="C2"]') as HTMLElement
    expect(cellC2.textContent).toBe('350')
    expect(cellC2.hasAttribute('data-numeric')).toBe(true)
    fireEvent.click(cellC2)

    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('C2')
    const formulaValue = container.querySelector('[data-slot="spreadsheet-formula-value"]')
    expect(formulaValue?.textContent).toBe('=SUM(100,250)')
    expect(formulaValue?.querySelector('[data-token-kind="fn"]')?.textContent).toBe('SUM')
    expect(cellC2.hasAttribute('data-active')).toBe(true)

    // ArrowLeft moves active cell from C2 -> B2 ("TRUE").
    const grid = container.querySelector('[data-slot="spreadsheet-viewport"]') as HTMLElement
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('B2')
    expect(formulaValue?.textContent).toBe('TRUE')
  })

  it('formats prefix currency, Excel date serials, <cols> widths, and renders <mergeCells> cleanly', async () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <numFmts count="2">
          <numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/>
          <numFmt numFmtId="165" formatCode="0.0&quot; kB&quot;"/>
        </numFmts>
        <cellXfs count="4">
          <xf numFmtId="0"/>
          <xf numFmtId="164"/>
          <xf numFmtId="14"/>
          <xf numFmtId="165"/>
        </cellXfs>
      </styleSheet>`
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <cols>
          <col min="1" max="1" width="32"/>
        </cols>
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>Merged Title</t></is></c>
          </row>
          <row r="2">
            <c r="A2" s="1"><v>1234.5</v></c>
            <c r="B2" s="1"><v>-42.5</v></c>
            <c r="C2" s="2"><v>44927</v></c>
            <c r="D2" s="3"><v>12.4</v></c>
          </row>
        </sheetData>
        <mergeCells count="1">
          <mergeCell ref="A1:C1"/>
        </mergeCells>
      </worksheet>`
    const xlsx = await buildZipArchive([
      ['xl/styles.xml', stylesXml],
      ['xl/worksheets/sheet1.xml', sheetXml]
    ])

    const parsed = await parseXlsx(xlsx)
    const sheet = parsed.sheets[0]
    expect(sheet?.rows[1]?.cells).toEqual([
      [0, '$1,234.50'],
      [1, '-$42.50'],
      [2, '2023-01-01'],
      [3, '12.4 kB']
    ])
    // Explicit <cols> width 32 -> round(32*7.5+14) = 254px
    expect(sheet?.columnWidths[0]).toBe(254)
    expect(sheet?.merges).toEqual([{ startRow: 0, startCol: 0, endRow: 0, endCol: 2 }])
    // Numeric values include currency & unit numbers, and exclude Excel date serials (C2).
    expect(sheet?.numericValues).toEqual([
      [1, 0, 1234.5],
      [1, 1, -42.5],
      [1, 3, 12.4]
    ])

    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'bytes', bytes: xlsx }} name="styled.xlsx" />
    )
    await waitFor(() => {
      expect(screen.getByText('$1,234.50')).toBeTruthy()
    })
    const mergedCell = container.querySelector('[data-cell-ref="A1"]')
    expect(mergedCell?.getAttribute('aria-colspan')).toBe('3')
    expect(mergedCell?.hasAttribute('data-merged')).toBe(true)
    expect(container.querySelector('[data-cell-ref="B1"]')).toBeNull()
    expect(container.querySelector('[data-cell-ref="C1"]')).toBeNull()
  })

  it('supports drag & Shift range selection, header selection, selection Sum, Ctrl+C TSV copy, arrow auto-scroll, and zoom', async () => {
    const csv = ['Item,Cost,Qty', 'Alpha,10.5,2', 'Beta,20.25,3', 'Gamma,9.25,5'].join('\n')
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'text', text: csv }} name="budget.csv" />
    )

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeTruthy()
    })

    // Drag across B2 -> B4 to select numeric Cost values (10.5 + 20.25 + 9.25 = 40)
    const cellB2 = container.querySelector('[data-cell-ref="B2"]')
    const cellB4 = container.querySelector('[data-cell-ref="B4"]')
    expect(cellB2).not.toBeNull()
    expect(cellB4).not.toBeNull()
    if (cellB2 && cellB4) {
      fireEvent.pointerDown(cellB2, { button: 0 })
      fireEvent.pointerEnter(cellB4)
      fireEvent.pointerUp(window)
    }

    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe(
      'B2:B4'
    )
    expect(container.querySelector('[data-slot="spreadsheet-selection-sum"]')?.textContent).toBe(
      'Sum: 40'
    )
    expect(container.querySelector('[data-slot="spreadsheet-selection-overlay"]')).not.toBeNull()
    expect(cellB2?.hasAttribute('data-range-anchor')).toBe(true)
    expect(cellB2?.hasAttribute('data-in-range')).toBe(false)
    expect(cellB4?.hasAttribute('data-in-range')).toBe(true)

    // Ctrl+C copies TSV to clipboard and flashes Copied status pill
    const grid = container.querySelector('[data-slot="spreadsheet-viewport"]')
    expect(grid).not.toBeNull()
    if (grid) {
      fireEvent.keyDown(grid, { key: 'c', ctrlKey: true })
    }
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('10.5\n20.25\n9.25')
      expect(container.querySelector('[data-slot="spreadsheet-copied"]')?.textContent).toBe(
        'Copied'
      )
    })

    // Clicking column header C selects entire column C (C1:C4, Sum = 2 + 3 + 5 = 10)
    fireEvent.pointerDown(screen.getByRole('columnheader', { name: 'C' }), { button: 0 })
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe(
      'C1:C4'
    )
    expect(container.querySelector('[data-slot="spreadsheet-selection-sum"]')?.textContent).toBe(
      'Sum: 10'
    )

    // Clicking Select-all corner button (nested inside structural columnheader) selects A1:C4
    const selectAllBtn = screen.getByRole('button', { name: 'Select all cells' })
    expect(selectAllBtn.getAttribute('role')).toBeNull()
    expect(selectAllBtn.parentElement?.getAttribute('role')).toBe('columnheader')
    expect(selectAllBtn.parentElement?.getAttribute('aria-colindex')).toBe('1')
    fireEvent.click(selectAllBtn)
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe(
      'A1:C4'
    )

    // Zoom in via segmented pill + button updates zoom indicator and resets via dropdown 100% preset
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByRole('button', { name: 'Zoom (125%)' }).textContent).toBe('125%')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom (125%)' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: '100%' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Zoom (100%)' }).textContent).toBe('100%')
    })
  })

  it('enforces scaled XML maxNodes for large sheets, maxSheetCount cap, and CSV/TSV maxUncompressedBytes + AbortSignal (P0-7)', async () => {
    // 85,000 <si><t>a</t></si> entries exceed default 250k XML node cap (~255k nodes) yet parse cleanly with scaled maxNodes.
    const sharedParts: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    ]
    for (let i = 0; i < 85_000; i += 1) {
      sharedParts.push('<si><t>a</t></si>')
    }
    sharedParts.push('</sst>')
    const largeSstXlsx = await buildZipArchive(
      [
        ['xl/sharedStrings.xml', sharedParts.join('')],
        [
          'xl/worksheets/sheet1.xml',
          '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>84999</v></c></row></sheetData></worksheet>'
        ]
      ],
      { level: 0 }
    )
    const parsedLarge = await parseXlsx(largeSstXlsx)
    expect(parsedLarge.sheets[0]?.rows[0]?.cells).toEqual([[0, 'a']])

    // Repeated rId sheet amplification exceeding maxSheetCount throws MAX_SHEETS_EXCEEDED.
    const repeatedSheets = Array.from(
      { length: 6 },
      (_, idx) => `<sheet name="S${idx + 1}" sheetId="${idx + 1}" r:id="rId1"/>`
    ).join('')
    const amplifiedXlsx = await buildZipArchive([
      [
        'xl/workbook.xml',
        `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${repeatedSheets}</sheets></workbook>`
      ],
      [
        'xl/_rels/workbook.xml.rels',
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
      ],
      ['xl/worksheets/sheet1.xml', '<worksheet><sheetData/></worksheet>']
    ])
    await expect(parseXlsx(amplifiedXlsx, { maxSheetCount: 5 })).rejects.toMatchObject({
      name: 'SpreadsheetParseError',
      code: 'MAX_SHEETS_EXCEEDED'
    })

    // CSV/TSV inputs enforce maxUncompressedBytes and AbortSignal.
    const bigCsv = 'A,B\n' + 'x,y\n'.repeat(500)
    await expect(
      parseSpreadsheet(bigCsv, { format: 'csv', maxUncompressedBytes: 64 })
    ).rejects.toMatchObject({ name: 'SpreadsheetParseError', code: 'MAX_BYTES_EXCEEDED' })
    await expect(
      parseSpreadsheet(new TextEncoder().encode(bigCsv), {
        format: 'tsv',
        maxUncompressedBytes: 64
      })
    ).rejects.toMatchObject({ name: 'SpreadsheetParseError', code: 'MAX_BYTES_EXCEEDED' })

    const controller = new AbortController()
    controller.abort()
    await expect(
      parseSpreadsheet('A,B\n1,2', { format: 'csv', signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('navigates merged cells onto origin, detects RTL without KumiProvider, gives honest clipboard feedback, handles clicks after drag, supports [0.25, 4.0] zoom, sums CSV currency/percent, and stabilizes refs (P1-5)', async () => {
    const mergeSheetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1"><f>SUM(10,20)</f><v>30</v></c>
            <c r="D1" t="inlineStr"><is><t>RightOfMerge</t></is></c>
          </row>
          <row r="2">
            <c r="A2" t="inlineStr"><is><t>BelowA</t></is></c>
            <c r="C2" t="inlineStr"><is><t>BelowC</t></is></c>
          </row>
        </sheetData>
        <mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>
      </worksheet>`
    const mergeXlsx = await buildZipArchive([['xl/worksheets/sheet1.xml', mergeSheetXml]])

    const { container, unmount } = render(
      <SpreadsheetViewer source={{ kind: 'bytes', bytes: mergeXlsx }} name="merged.xlsx" />
    )

    await waitFor(() => {
      expect(screen.getByText('RightOfMerge')).toBeTruthy()
    })

    const grid = container.querySelector('[data-slot="spreadsheet-viewport"]') as HTMLElement
    // Start at A1 (merged A1:C1). ArrowRight skips covered B1/C1 and lands on D1.
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A1')
    expect(container.querySelector('[data-slot="spreadsheet-formula-value"]')?.textContent).toBe(
      '=SUM(10,20)'
    )

    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('D1')

    // ArrowLeft from D1 lands on covered C1 and resolves back to merge origin A1 + formula!
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A1')
    expect(container.querySelector('[data-slot="spreadsheet-formula-value"]')?.textContent).toBe(
      '=SUM(10,20)'
    )

    // ArrowUp from C2 lands on covered C1 and resolves onto A1!
    const cellC2 = container.querySelector('[data-cell-ref="C2"]') as HTMLElement
    fireEvent.click(cellC2)
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('C2')
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A1')
    unmount()

    // RTL without <KumiProvider dir="rtl"> reverses keyboard navigation via DOM dir detection.
    const sampleXlsx = await createSampleXlsx()
    const rtlRender = render(
      <div dir="rtl">
        <SpreadsheetViewer source={{ kind: 'bytes', bytes: sampleXlsx }} name="plain-rtl.xlsx" />
      </div>
    )
    await waitFor(() => {
      expect(screen.getByText('Kumi Grid')).toBeTruthy()
    })
    const rtlGrid = rtlRender.container.querySelector(
      '[data-slot="spreadsheet-viewport"]'
    ) as HTMLElement
    fireEvent.keyDown(rtlGrid, { key: 'ArrowLeft' })
    expect(
      rtlRender.container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent
    ).toBe('B1')
    rtlRender.unmount()

    // Honest clipboard feedback (no false "Copied" on reject), click after drag, CSV mixed $/%, zoom 400%, ref stability.
    const rejectWriteText = vi.fn(async () => {
      throw new Error('Permission denied')
    })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: rejectWriteText }
    })

    const csv = ['Item,Price,Rate,Qty', 'A,"$1,000.50",50%,2', 'B,-$250.25,25%,3'].join('\n')
    const workers: MockSpreadsheetWorker[] = []
    const csvSource = { kind: 'text' as const, text: csv }
    const csvView = render(
      <SpreadsheetViewer
        source={csvSource}
        name="mixed.csv"
        defaultZoom={3.5}
        workerSrc={() => {
          const worker = new MockSpreadsheetWorker({ autoRespond: true })
          workers.push(worker)
          // Why: Test double satisfying Worker surface for stabilization check.
          return worker as unknown as Worker
        }}
        defaultActiveSheet={0}
        onActiveSheetChange={() => {}}
      />
    )
    await waitFor(() => {
      expect(screen.getByText('$1,000.50')).toBeTruthy()
    })
    expect(workers).toHaveLength(1)

    // Zoom above 2.0 (3.5) is preserved under widened [0.25, 4.0] clamp.
    const canvas = csvView.container.querySelector('.kumi-spreadsheet-canvas') as HTMLElement
    expect(canvas.style.getPropertyValue('--kumi-spreadsheet-zoom')).toBe('3.5')

    // Rerendering with new inline workerSrc factory & onActiveSheetChange does NOT re-spawn Worker.
    csvView.rerender(
      <SpreadsheetViewer
        source={csvSource}
        name="mixed.csv"
        defaultZoom={3.5}
        workerSrc={() => {
          const worker = new MockSpreadsheetWorker({ autoRespond: true })
          workers.push(worker)
          // Why: New inline factory reference simulating parent re-render.
          return worker as unknown as Worker
        }}
        defaultActiveSheet={0}
        onActiveSheetChange={() => {}}
      />
    )
    expect(workers).toHaveLength(1)

    // Drag across B2 -> B3 ($1,000.50 + -$250.25 = 750.25) even though Qty column has plain numbers!
    const b2 = csvView.container.querySelector('[data-cell-ref="B2"]') as HTMLElement
    const b3 = csvView.container.querySelector('[data-cell-ref="B3"]') as HTMLElement
    const d2 = csvView.container.querySelector('[data-cell-ref="D2"]') as HTMLElement
    fireEvent.pointerDown(b2, { button: 0 })
    fireEvent.pointerEnter(b3)
    fireEvent.pointerUp(window)
    expect(
      csvView.container.querySelector('[data-slot="spreadsheet-selection-sum"]')?.textContent
    ).toBe('Sum: 750.25')

    // Rejected clipboard writeText must NOT flash "Copied".
    const csvGrid = csvView.container.querySelector(
      '[data-slot="spreadsheet-viewport"]'
    ) as HTMLElement
    fireEvent.keyDown(csvGrid, { key: 'c', ctrlKey: true })
    await waitFor(() => {
      expect(rejectWriteText).toHaveBeenCalledTimes(1)
    })
    expect(csvView.container.querySelector('[data-slot="spreadsheet-copied"]')).toBeNull()

    // Clicking another cell immediately after drag-selection must NOT be dropped!
    fireEvent.click(d2)
    expect(
      csvView.container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent
    ).toBe('D2')
  })

  it('preserves user scroll/selection on zoom during active Find, measures CJK widths wider than ASCII, and rejects unsafe workerSrc schemes', async () => {
    // 1. CJK column width measurement counts wide characters as 2 display columns.
    const cjkWorkbook = parseDelimitedSpreadsheet(
      '列A,ColB\n销售收入汇总报告,12345678',
      ',',
      'CJK',
      'csv'
    )
    const cjkWidth = cjkWorkbook.sheets[0]?.columnWidths[0] ?? 0
    const asciiWidth = cjkWorkbook.sheets[0]?.columnWidths[1] ?? 0
    expect(cjkWidth).toBeGreaterThan(asciiWidth)

    // 2. Zooming while a Find match is active must NOT hijack scrollTop or overwrite the user's selected cell.
    const rows = ['ID,Label']
    for (let i = 1; i <= 100; i += 1) {
      rows.push(`${i},${i === 80 ? 'NeedleHit' : `Row-${i}`}`)
    }
    const { container, unmount } = render(
      <SpreadsheetViewer source={{ kind: 'text', text: rows.join('\n') }} name="zoom-find.csv" />
    )
    await waitFor(() => {
      expect(screen.getByText('Row-1')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'NeedleHit' } })
    await waitFor(() => {
      expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe(
        'B81'
      )
    })

    const viewport = container.querySelector('[data-slot="spreadsheet-viewport"]')
    expect(viewport instanceof HTMLElement).toBe(true)
    if (viewport instanceof HTMLElement) {
      viewport.scrollTop = 0
      fireEvent.scroll(viewport)
    }
    await waitFor(() => {
      expect(container.querySelector('[data-cell-ref="A2"]')).not.toBeNull()
    })
    const cellA2 = container.querySelector('[data-cell-ref="A2"]')
    if (cellA2) {
      fireEvent.click(cellA2)
    }
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A2')

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByRole('button', { name: 'Zoom (125%)' }).textContent).toBe('125%')
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A2')
    if (viewport instanceof HTMLElement) {
      expect(viewport.scrollTop).toBe(0)
    }
    unmount()

    // 3. Unsafe workerSrc scheme transitions cleanly to error state.
    const unsafeView = render(
      <SpreadsheetViewer
        data-testid="sheet-unsafe"
        source={{ kind: 'text', text: 'A,B\n1,2' }}
        name="unsafe.csv"
        workerSrc="data:text/javascript,evil()"
      />
    )
    await waitFor(() => {
      expect(screen.getByTestId('sheet-unsafe').getAttribute('data-viewer-status')).toBe('error')
    })
    unsafeView.unmount()
  })

  it('rejects styles.xml DOCTYPE/ENTITY payloads while preserving fallback on non-security malformed styles.xml', async () => {
    const validSheet =
      '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" s="1"><v>42</v></c></row></sheetData></worksheet>'

    const doctypeStylesXlsx = await buildZipArchive([
      ['xl/styles.xml', '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><styleSheet/>'],
      ['xl/worksheets/sheet1.xml', validSheet]
    ])
    await expect(parseXlsx(doctypeStylesXlsx)).rejects.toMatchObject({
      name: 'XmlParseError',
      code: 'FORBIDDEN_DOCTYPE'
    })

    const entityStylesXlsx = await buildZipArchive([
      [
        'xl/styles.xml',
        '<?xml version="1.0"?><!ENTITY xxe SYSTEM "file:///etc/passwd"><styleSheet/>'
      ],
      ['xl/worksheets/sheet1.xml', validSheet]
    ])
    await expect(parseXlsx(entityStylesXlsx)).rejects.toMatchObject({
      name: 'XmlParseError',
      code: 'FORBIDDEN_ENTITY'
    })

    // Non-security malformed optional styles.xml still falls back to raw cell value cleanly.
    const malformedStylesXlsx = await buildZipArchive([
      ['xl/styles.xml', '<styleSheet><unclosed'],
      ['xl/worksheets/sheet1.xml', validSheet]
    ])
    const fallbackWorkbook = await parseXlsx(malformedStylesXlsx)
    expect(fallbackWorkbook.sheets[0]?.rows[0]?.cells).toEqual([[0, '42']])
  })

  it('clamps >100 decimal digits in crafted formatCode to 20 without throwing RangeError', async () => {
    const craftedFormat = `0.${'0'.repeat(120)}`
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <numFmts count="1">
          <numFmt numFmtId="164" formatCode="${craftedFormat}"/>
        </numFmts>
        <cellXfs count="2">
          <xf numFmtId="0"/>
          <xf numFmtId="164"/>
        </cellXfs>
      </styleSheet>`
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" s="1"><v>3.5</v></c>
          </row>
        </sheetData>
      </worksheet>`

    const xlsx = await buildZipArchive([
      ['xl/styles.xml', stylesXml],
      ['xl/worksheets/sheet1.xml', sheetXml]
    ])

    const parsed = await parseXlsx(xlsx)
    expect(parsed.sheets[0]?.rows[0]?.cells).toEqual([[0, `3.5${'0'.repeat(19)}`]])
  })

  it('wraps raw zip.js archive and decompression errors in SpreadsheetParseError("INVALID_ARCHIVE")', async () => {
    const notAZip = new Uint8Array([0x4e, 0x4f, 0x54, 0x2d, 0x5a, 0x49, 0x50, 0x21])
    await expect(parseXlsx(notAZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof SpreadsheetParseError && err.code === 'INVALID_ARCHIVE'
    )

    // Corrupt deflate payload bytes inside an otherwise valid ZIP structure -> wraps decompression failure.
    const validZip = await buildZipArchive(
      [
        [
          'xl/worksheets/sheet1.xml',
          `<worksheet><sheetData>${'A'.repeat(200)}</sheetData></worksheet>`
        ]
      ],
      { level: 6 }
    )
    const corruptedZip = validZip.slice()
    // Flip bytes inside the compressed entry payload right after the local header (~offset 60).
    for (let i = 60; i < Math.min(corruptedZip.length - 40, 80); i += 1) {
      corruptedZip[i] = (corruptedZip[i] ?? 0) ^ 0xff
    }
    await expect(parseXlsx(corruptedZip)).rejects.toSatisfy(
      (err: unknown) => err instanceof SpreadsheetParseError && err.code === 'INVALID_ARCHIVE'
    )
  })

  it('validates workerSrc() factory return value and reports clean error state without silent fallback', async () => {
    const invalidFactories: ReadonlyArray<() => Worker> = [
      // Why: Intentionally testing runtime validation of malformed workerSrc() return values.
      () => null as unknown as Worker,
      // Why: Intentionally testing missing terminate() method on workerSrc() return value.
      () => ({ postMessage: () => {} }) as unknown as Worker,
      // Why: Intentionally testing missing postMessage() method on workerSrc() return value.
      () => ({ terminate: () => {} }) as unknown as Worker
    ]

    for (let i = 0; i < invalidFactories.length; i += 1) {
      const factory = invalidFactories[i]
      if (!factory) continue
      const view = render(
        <SpreadsheetViewer
          data-testid={`invalid-worker-${i}`}
          source={{ kind: 'text', text: 'A,B\n1,2' }}
          name={`invalid-${i}.csv`}
          workerSrc={factory}
        />
      )
      await waitFor(() => {
        expect(screen.getByTestId(`invalid-worker-${i}`).getAttribute('data-viewer-status')).toBe(
          'error'
        )
      })
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toMatch(/workerSrc/i)
      view.unmount()
    }
  })

  it('sets sanitized cell IDs and tracks aria-activedescendant on role="grid"', async () => {
    const csv = 'ColA,ColB\nAlpha,10\nBeta,20'
    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'text', text: csv }} name="a11y.csv" />
    )

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeTruthy()
    })

    const grid = screen.getByRole('grid', { name: 'a11y' })
    const cellA1 = container.querySelector('[data-cell-ref="A1"]')
    const cellB1 = container.querySelector('[data-cell-ref="B1"]')
    const cellB2 = container.querySelector('[data-cell-ref="B2"]')
    expect(cellA1?.id).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(grid.getAttribute('aria-activedescendant')).toBe(cellA1?.id)

    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    expect(grid.getAttribute('aria-activedescendant')).toBe(cellB1?.id)

    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    expect(grid.getAttribute('aria-activedescendant')).toBe(cellB2?.id)

    const resolvedEl = grid.getAttribute('aria-activedescendant')
      ? document.getElementById(grid.getAttribute('aria-activedescendant') ?? '')
      : null
    expect(resolvedEl).toBe(cellB2)
  })

  it('supports controlled activeSheet with symmetric onActiveSheetChange and uncontrolled defaultActiveSheet', async () => {
    const xlsx = await createSampleXlsx()
    const onActiveSheetChange = vi.fn()

    // 1. Controlled mode: stays on activeSheet={0} until parent updates prop, and resets selection on prop switch.
    const controlled = render(
      <SpreadsheetViewer
        source={{ kind: 'bytes', bytes: xlsx }}
        name="controlled.xlsx"
        activeSheet={0}
        onActiveSheetChange={onActiveSheetChange}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Kumi Grid')).toBeTruthy()
    })
    expect(onActiveSheetChange).not.toHaveBeenCalled()

    // Select C2 on sheet 0 before requesting switch.
    const cellC2 = controlled.container.querySelector('[data-cell-ref="C2"]')
    if (cellC2) {
      fireEvent.click(cellC2)
    }
    expect(
      controlled.container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent
    ).toBe('C2')

    // Click Details tab -> notifies host with (1, 'Details'), does NOT switch while prop remains 0.
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }))
    expect(onActiveSheetChange).toHaveBeenCalledTimes(1)
    expect(onActiveSheetChange).toHaveBeenCalledWith(1, 'Details')
    expect(screen.getByText('Kumi Grid')).toBeTruthy()
    expect(screen.queryByText('APAC')).toBeNull()

    // Parent updates activeSheet={1} -> switches to Details and resets active cell to A1.
    controlled.rerender(
      <SpreadsheetViewer
        source={{ kind: 'bytes', bytes: xlsx }}
        name="controlled.xlsx"
        activeSheet={1}
        onActiveSheetChange={onActiveSheetChange}
      />
    )
    await waitFor(() => {
      expect(screen.getByText('APAC')).toBeTruthy()
    })
    expect(
      controlled.container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent
    ).toBe('A1')
    expect(onActiveSheetChange).toHaveBeenCalledTimes(1)
    controlled.unmount()

    // 2. Uncontrolled mode with defaultActiveSheet={1} starts on Details and notifies onActiveSheetChange on click.
    const uncontrolledSpy = vi.fn()
    render(
      <SpreadsheetViewer
        source={{ kind: 'bytes', bytes: xlsx }}
        name="uncontrolled.xlsx"
        defaultActiveSheet={1}
        onActiveSheetChange={uncontrolledSpy}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('APAC')).toBeTruthy()
    })
    expect(uncontrolledSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
    expect(screen.getByText('Kumi Grid')).toBeTruthy()
    expect(uncontrolledSpy).toHaveBeenCalledTimes(1)
    expect(uncontrolledSpy).toHaveBeenCalledWith(0, 'Summary')
  })

  it('wires all spreadsheet UI/ARIA labels to custom labels overrides and respects compact density', async () => {
    const csv = 'Item,Value\nA,10\nB,25'
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    const { container, unmount } = render(
      <KumiProvider density="compact">
        <SpreadsheetViewer
          source={{ kind: 'text', text: csv }}
          name="localized.csv"
          labels={{
            find: 'Buscar en documento',
            formulaBar: 'Barra de fórmulas',
            activeCell: 'Celda activa',
            selectAll: 'Seleccionar todo',
            worksheets: 'Hojas de cálculo',
            copied: 'Copiado',
            selectionSum: (sumText) => `Suma: ${sumText}`,
            sheetStats: (rows, cols) => `${rows} filas × ${cols} cols`
          }}
        />
      </KumiProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('25')).toBeTruthy()
    })

    const viewerEl = container.querySelector('[data-slot="spreadsheet-viewer"]')
    expect(viewerEl?.getAttribute('data-kumi-density')).toBe('compact')
    const firstRow = container.querySelector('[data-slot="spreadsheet-row"]') as HTMLElement | null
    expect(firstRow?.style.height).toBe('26px')

    expect(screen.getByRole('button', { name: 'Buscar en documento' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Barra de fórmulas' })).toBeTruthy()
    expect(screen.getByLabelText('Celda activa')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Seleccionar todo' })).toBeTruthy()
    expect(screen.getByRole('tablist', { name: 'Hojas de cálculo' })).toBeTruthy()
    expect(screen.getByText('3 filas × 2 cols')).toBeTruthy()

    const b2 = container.querySelector('[data-cell-ref="B2"]')
    const b3 = container.querySelector('[data-cell-ref="B3"]')
    if (b2 && b3) {
      fireEvent.pointerDown(b2, { button: 0 })
      fireEvent.pointerEnter(b3)
      fireEvent.pointerUp(window)
    }
    expect(screen.getByText('Suma: 35')).toBeTruthy()

    const grid = container.querySelector('[data-slot="spreadsheet-viewport"]')
    if (grid) {
      fireEvent.keyDown(grid, { key: 'c', ctrlKey: true })
    }
    await waitFor(() => {
      expect(screen.getByText('Copiado')).toBeTruthy()
    })
    unmount()

    // Empty sheet custom label
    render(
      <SpreadsheetViewer
        source={{ kind: 'text', text: '' }}
        name="empty.csv"
        labels={{ emptySheet: 'Hoja vacía.' }}
      />
    )
    await waitFor(() => {
      expect(screen.getByText('Hoja vacía.')).toBeTruthy()
    })
  })

  it('handles full-sheet <mergeCell ref="A1:XFD1048576"/> without OOM and rejects out-of-bounds rows/merges (P0-2)', async () => {
    const hugeMergeXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>Full Sheet Banner</t></is></c>
          </row>
          <row r="999999999">
            <c r="A999999999" t="inlineStr"><is><t>OutOfBounds</t></is></c>
          </row>
        </sheetData>
        <mergeCells count="2">
          <mergeCell ref="A1:XFD1048576"/>
          <mergeCell ref="A1:XFE1048577"/>
        </mergeCells>
      </worksheet>`

    const xlsx = await buildZipArchive([['xl/worksheets/sheet1.xml', hugeMergeXml]])

    const start = performance.now()
    const workbook = await parseXlsx(xlsx)
    const sheet = workbook.sheets[0]
    expect(sheet?.rowCount).toBe(1_048_576)
    expect(sheet?.colCount).toBe(16_384)
    expect(sheet?.merges).toEqual([{ startRow: 0, startCol: 0, endRow: 1_048_575, endCol: 16_383 }])
    expect(sheet?.rows).toHaveLength(1)

    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'bytes', bytes: xlsx }} name="huge-merge.xlsx" />
    )
    await waitFor(() => {
      expect(container.querySelector('[data-cell-ref="A1"]')?.textContent).toBe('Full Sheet Banner')
    })
    const elapsedMs = performance.now() - start
    expect(elapsedMs).toBeLessThan(3000)

    const originCell = container.querySelector('[data-cell-ref="A1"]')
    expect(originCell?.hasAttribute('data-merged')).toBe(true)
    expect(originCell?.getAttribute('aria-colspan')).toBe('16384')
    expect(originCell?.getAttribute('aria-rowspan')).toBe('1048576')
    // Covered neighbor B1 must not be rendered separately.
    expect(container.querySelector('[data-cell-ref="B1"]')).toBeNull()
    expect(screen.queryByText('OutOfBounds')).toBeNull()
  })

  it('does not intercept Tab or Shift+Tab on the grid (WCAG 2.1.2) and uses semantic <output> for active cell ref', async () => {
    const csv = 'ColA,ColB\n1,2\n3,4'
    const { container } = render(
      <SpreadsheetViewer source={{ kind: 'text', text: csv }} name="tab-exit.csv" />
    )

    await waitFor(() => {
      expect(container.querySelector('[data-cell-ref="A1"]')).not.toBeNull()
    })

    const grid = container.querySelector('[data-slot="spreadsheet-viewport"]')
    expect(grid).not.toBeNull()
    if (!grid) return

    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    fireEvent(grid, tabEvent)
    expect(tabEvent.defaultPrevented).toBe(false)

    const shiftTabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    })
    fireEvent(grid, shiftTabEvent)
    expect(shiftTabEvent.defaultPrevented).toBe(false)
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('A1')

    // ArrowRight and Enter still navigate within the grid and prevent default scrolling.
    const arrowEvent = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true
    })
    fireEvent(grid, arrowEvent)
    expect(arrowEvent.defaultPrevented).toBe(true)
    expect(container.querySelector('[data-slot="spreadsheet-active-ref"]')?.textContent).toBe('B1')

    const activeRefEl = screen.getByLabelText('Active cell')
    expect(activeRefEl.tagName).toBe('OUTPUT')
  })
})
