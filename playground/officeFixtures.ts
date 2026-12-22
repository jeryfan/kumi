// Pure in-memory PDF, PPTX, XLSX, and DOCX fixture builders for live Kumi Playground previews.
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'

let cachedPdf: Uint8Array | null = null
let cachedPptx: Uint8Array | null = null
let cachedXlsx: Uint8Array | null = null
let cachedDocx: Uint8Array | null = null

async function zipTextEntries(
  entries: ReadonlyArray<{ readonly path: string; readonly content: string }>,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const writer = new Uint8ArrayWriter()
  const zip = new ZipWriter(writer, { useWebWorkers: false })
  for (const entry of entries) {
    if (signal?.aborted) {
      await zip.close()
      throw new DOMException('Aborted', 'AbortError')
    }
    await zip.add(entry.path, new TextReader(entry.content), { useWebWorkers: false })
  }
  await zip.close()
  return writer.getData()
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function pdfText(
  x: number,
  y: number,
  font: 'F1' | 'F2' | 'F3',
  size: number,
  text: string,
  rgb = '0.06 0.09 0.16'
): string {
  return `BT ${rgb} rg /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`
}

function pdfRect(
  x: number,
  y: number,
  w: number,
  h: number,
  fillRgb: string,
  strokeRgb?: string
): string {
  const op = strokeRgb ? 'B' : 'f'
  return `${fillRgb} rg ${strokeRgb ? `${strokeRgb} RG 0.8 w ` : ''}${x} ${y} ${w} ${h} re ${op}`
}

function pdfLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeRgb = '0.80 0.84 0.89'
): string {
  return `${strokeRgb} RG 0.75 w ${x1} ${y1} m ${x2} ${y2} l S`
}

function buildPdfHeader(pageNum: number, sectionLabel: string): string[] {
  return [
    pdfRect(0, 770, 595, 72, '0.06 0.09 0.16'),
    pdfRect(0, 766, 595, 4, '0.15 0.39 0.92'),
    pdfText(
      48,
      804,
      'F2',
      16,
      '@jeryfan/kumi - Workbench Component Architecture',
      '0.97 0.98 0.99'
    ),
    pdfText(48, 785, 'F1', 10, `${sectionLabel}   |   React 19 Pure-Web Suite`, '0.64 0.72 0.82'),
    pdfLine(48, 48, 547, 48),
    pdfText(48, 32, 'F1', 9, '@jeryfan/kumi | MIT Open-Source Specification', '0.45 0.51 0.60'),
    pdfText(506, 32, 'F1', 9, `Page ${pageNum} / 3`, '0.45 0.51 0.60')
  ]
}

/** Build a valid 3-page PDF 1.4 Uint8Array with vector cards, selectable text, and /Outlines bookmarks. */
export function buildKumiPdfBytes(): Uint8Array {
  if (cachedPdf) return cachedPdf

  const page1 = [
    ...buildPdfHeader(1, 'Section 1 - Acyclic Architecture'),
    pdfText(48, 724, 'F2', 20, '1. Strict L0 -> L1 -> L2 Layering'),
    pdfText(
      48,
      700,
      'F1',
      11,
      'Kumi keeps consumer bundles lean by isolating Base UI adapters inside L1 and splitting',
      '0.20 0.25 0.33'
    ),
    pdfText(
      48,
      684,
      'F1',
      11,
      'heavy format plugins behind optional peer subpaths with zero cross-domain leakage:',
      '0.20 0.25 0.33'
    ),
    pdfRect(48, 560, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(48, 658, 240, 4, '0.15 0.39 0.92'),
    pdfText(62, 634, 'F2', 13, '@jeryfan/kumi/tab-group'),
    pdfText(62, 616, 'F1', 10, 'Detached TabBar & TabViewport,', '0.28 0.33 0.41'),
    pdfText(62, 602, 'F1', 10, '3-way menus & optional @dnd-kit.', '0.28 0.33 0.41'),
    pdfText(62, 578, 'F3', 9.5, 'shell domain | 0 optional peers', '0.11 0.31 0.85'),

    pdfRect(307, 560, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(307, 658, 240, 4, '0.03 0.57 0.70'),
    pdfText(321, 634, 'F2', 13, '@jeryfan/kumi/panel-group'),
    pdfText(321, 616, 'F1', 10, 'Primary Bento auto-grid, Split <->', '0.28 0.33 0.41'),
    pdfText(321, 602, 'F1', 10, 'Grouped, 5-zone dock & Undo/Redo.', '0.28 0.33 0.41'),
    pdfText(321, 578, 'F3', 9.5, 'shell domain | Portal pool safe', '0.03 0.57 0.70'),

    pdfRect(48, 438, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(48, 536, 240, 4, '0.05 0.58 0.53'),
    pdfText(62, 512, 'F2', 13, '@jeryfan/kumi/viewer'),
    pdfText(62, 494, 'F1', 10, 'Two-stage loading, floating Find,', '0.28 0.33 0.41'),
    pdfText(62, 480, 'F1', 10, 'hover-reveal rail & sanitize API.', '0.28 0.33 0.41'),
    pdfText(62, 456, 'F3', 9.5, 'viewers core | RFC 3986 safe', '0.05 0.58 0.53'),

    pdfRect(307, 438, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(307, 536, 240, 4, '0.49 0.23 0.93'),
    pdfText(321, 512, 'F2', 13, 'Format Plugins (PDF/PPT/XLSX)'),
    pdfText(321, 494, 'F1', 10, 'Offline PDF.js, spatial PPTX,', '0.28 0.33 0.41'),
    pdfText(321, 480, 'F1', 10, 'OOXML Spreadsheet, DOCX & ZIP.', '0.28 0.33 0.41'),
    pdfText(321, 456, 'F3', 9.5, 'Worker parsers | ZIP bomb caps', '0.49 0.23 0.93'),

    pdfRect(48, 326, 499, 86, '0.94 0.97 1.00', '0.75 0.86 0.99'),
    pdfText(64, 386, 'F2', 12, 'Try Hover Rail & Floating Search', '0.11 0.31 0.85'),
    pdfText(
      64,
      366,
      'F1',
      10.5,
      'Hover the left-edge ticks to open the glassmorphic Pages/Outline drawer, or click Dock to pin it.',
      '0.12 0.23 0.54'
    ),
    pdfText(
      64,
      348,
      'F1',
      10.5,
      'Click Search or press Cmd/Ctrl+F and search for "Kumi", "skipLibCheck", or "PanelGroup".',
      '0.12 0.23 0.54'
    )
  ].join('\n')

  const page2 = [
    ...buildPdfHeader(2, 'Section 2 - Hover Rail & Security'),
    pdfText(48, 724, 'F2', 20, '2. Styling & Security Invariants'),
    pdfText(48, 696, 'F2', 13, '2.1 Scoped Styles & Zero !important'),
    pdfText(
      48,
      676,
      'F1',
      11,
      'Every stylesheet declares @layer components.kumi and derives all surfaces from --kumi-* tokens.',
      '0.20 0.25 0.33'
    ),
    pdfText(
      48,
      660,
      'F1',
      11,
      'Embedded viewers automatically shed outer frames inside PanelGroup and TabGroup containers.',
      '0.20 0.25 0.33'
    ),
    pdfText(48, 622, 'F2', 13, '2.2 Hardened Document Preview Sandbox'),
    pdfRect(48, 476, 499, 130, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfText(64, 580, 'F2', 11, '1. Offline PDF.js Worker Asset Bundling'),
    pdfText(
      76,
      564,
      'F1',
      10,
      'kumiPdfAssetsPlugin serves worker, CMaps, and standard fonts locally with zero CDN fallback.',
      '0.28 0.33 0.41'
    ),
    pdfText(64, 540, 'F2', 11, '2. Streaming ZIP Bomb & Zip-Slip Protection'),
    pdfText(
      76,
      524,
      'F1',
      10,
      'PPTX, XLSX, DOCX, and Archive parsers enforce byte, ratio, and entry limits before allocation.',
      '0.28 0.33 0.41'
    ),
    pdfText(64, 500, 'F2', 11, '3. Flat Allowlist HTML/Markdown Sanitizer'),
    pdfText(
      76,
      484,
      'F1',
      10,
      'Pure ESM @jeryfan/kumi/viewer/sanitize strips scriptable tags, event attrs, and unsafe URLs.',
      '0.28 0.33 0.41'
    )
  ].join('\n')

  const rows: readonly (readonly [string, string, string, string])[] = [
    ['@jeryfan/kumi/tab-group', 'Detached + DnD', '0 leaks', 'PASS'],
    ['@jeryfan/kumi/panel-group', 'Bento + Dock', '0 leaks', 'PASS'],
    ['@jeryfan/kumi/viewer', 'Hover rail + Find', '0 leaks', 'PASS'],
    ['@jeryfan/kumi/pdf + slides', 'Offline + Worker', '0 leaks', 'PASS']
  ]

  const page3Lines: string[] = [
    ...buildPdfHeader(3, 'Section 3 - Verification & Benchmarks'),
    pdfText(48, 724, 'F2', 20, '3. Release Verification Matrix'),
    pdfText(
      48,
      698,
      'F1',
      11,
      'Every release executes isolated npm-pack sandboxes with skipLibCheck: false across Node16 and Bundler.',
      '0.20 0.25 0.33'
    ),
    pdfRect(48, 644, 499, 30, '0.94 0.96 0.98', '0.80 0.84 0.89'),
    pdfText(60, 655, 'F2', 10.5, 'Subpath'),
    pdfText(238, 655, 'F2', 10.5, 'Highlight'),
    pdfText(374, 655, 'F2', 10.5, '.d.ts Audit'),
    pdfText(476, 655, 'F2', 10.5, 'Status')
  ]

  rows.forEach((row, idx) => {
    const y = 612 - idx * 32
    page3Lines.push(
      pdfRect(48, y, 499, 32, idx % 2 === 0 ? '1 1 1' : '0.98 0.99 1', '0.85 0.88 0.92'),
      pdfText(60, y + 11, 'F3', 9.5, row[0]),
      pdfText(238, y + 11, 'F1', 10, row[1], '0.20 0.25 0.33'),
      pdfText(374, y + 11, 'F1', 10, row[2], '0.20 0.25 0.33'),
      pdfText(476, y + 11, 'F2', 10, row[3], '0.08 0.50 0.24')
    )
  })

  page3Lines.push(
    pdfRect(48, 430, 499, 64, '0.94 0.99 0.96', '0.73 0.97 0.82'),
    pdfText(64, 470, 'F2', 12, 'All 7 Pack & Boundary Gates Verified', '0.08 0.50 0.24'),
    pdfText(
      64,
      450,
      'F1',
      10.5,
      'Zero peer dependency leakage, zero global CSS pollution, and full RTL + dark mode parity.',
      '0.08 0.33 0.18'
    )
  )

  const pageStreams = [page1, page2, page3Lines.join('\n')]
  const encoder = new TextEncoder()
  const objects: string[] = []
  objects[1] = '<< /Type /Catalog /Pages 2 0 R /Outlines 12 0 R /PageMode /UseOutlines >>'
  objects[2] = '<< /Type /Pages /Kids [6 0 R 8 0 R 10 0 R] /Count 3 >>'
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
  objects[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'

  const pageObjIds = [6, 8, 10]
  pageStreams.forEach((stream, idx) => {
    const pageId = pageObjIds[idx] ?? 6
    const streamId = pageId + 1
    const len = encoder.encode(stream).length
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${streamId} 0 R >>`
    objects[streamId] = `<< /Length ${len} >>\nstream\n${stream}\nendstream`
  })

  objects[12] = '<< /Type /Outlines /First 13 0 R /Last 15 0 R /Count 3 >>'
  objects[13] =
    '<< /Title (1. Acyclic Architecture) /Parent 12 0 R /Next 14 0 R /Dest [6 0 R /Fit] >>'
  objects[14] =
    '<< /Title (2. Hover Rail & Security) /Parent 12 0 R /Prev 13 0 R /Next 15 0 R /Dest [8 0 R /Fit] >>'
  objects[15] =
    '<< /Title (3. Verification & Benchmarks) /Parent 12 0 R /Prev 14 0 R /Dest [10 0 R /Fit] >>'

  let output = '%PDF-1.4\n%\u00FF\u00FF\u00FF\u00FF\n'
  const offsets: number[] = [0]
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = encoder.encode(output).length
    output += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }

  const xrefOffset = encoder.encode(output).length
  output += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id += 1) {
    output += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`
  }
  output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  cachedPdf = encoder.encode(output)
  return cachedPdf
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function pxToEmu(px: number): number {
  return Math.round(px * 9525)
}

function makePptxShape({
  id,
  name,
  x,
  y,
  w,
  h,
  fillHex,
  strokeHex,
  preset = 'roundRect',
  paragraphs
}: {
  readonly id: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly fillHex?: string
  readonly strokeHex?: string
  readonly preset?: 'rect' | 'roundRect'
  readonly paragraphs: readonly {
    readonly text: string
    readonly sizePt: number
    readonly colorHex: string
    readonly bold?: boolean
    readonly align?: 'l' | 'ctr' | 'r'
  }[]
}): string {
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${pxToEmu(x)}" y="${pxToEmu(y)}"/><a:ext cx="${pxToEmu(w)}" cy="${pxToEmu(h)}"/></a:xfrm>
      <a:prstGeom prst="${preset}"><a:avLst/></a:prstGeom>
      ${fillHex ? `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>` : '<a:noFill/>'}
      ${strokeHex ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${strokeHex}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>'}
    </p:spPr>
    <p:txBody>
      <a:bodyPr wrap="square" lIns="137160" rIns="137160" tIns="91440" bIns="91440" anchor="t"/>
      <a:lstStyle/>
      ${paragraphs
        .map(
          (p) => `<a:p>
            <a:pPr algn="${p.align ?? 'l'}"/>
            <a:r>
              <a:rPr lang="en-US" sz="${Math.round(p.sizePt * 100)}"${p.bold ? ' b="1"' : ''}>
                <a:solidFill><a:srgbClr val="${p.colorHex}"/></a:solidFill>
              </a:rPr>
              <a:t>${escapeXml(p.text)}</a:t>
            </a:r>
          </a:p>`
        )
        .join('')}
    </p:txBody>
  </p:sp>`
}

function makePptxSlide(bgHex: string, bodyXml: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${bodyXml}
    </p:spTree>
  </p:cSld>
</p:sld>`
}

function makePptxNotes(noteText: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escapeXml(noteText)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`
}

/** Build a valid 4-slide 16:9 OOXML .pptx deck with spatial cards and speaker notes for SlidesViewer. */
export async function buildKumiPptxBytes(signal?: AbortSignal): Promise<Uint8Array> {
  if (cachedPptx) return cachedPptx

  const slide1 = makePptxSlide(
    '0F172A',
    [
      makePptxShape({
        id: 2,
        name: 'AccentBar',
        x: 64,
        y: 112,
        w: 96,
        h: 8,
        fillHex: '38BDF8',
        preset: 'rect',
        paragraphs: [{ text: '', sizePt: 8, colorHex: '38BDF8' }]
      }),
      makePptxShape({
        id: 3,
        name: 'Title',
        x: 64,
        y: 140,
        w: 820,
        h: 136,
        paragraphs: [
          { text: '@jeryfan/kumi Workbench Suite', sizePt: 38, colorHex: 'F8FAFC', bold: true },
          {
            text: 'React 19 TabGroup, PanelGroup & Modular FileViewer',
            sizePt: 19,
            colorHex: '94A3B8'
          }
        ]
      }),
      makePptxShape({
        id: 4,
        name: 'Pill1',
        x: 64,
        y: 332,
        w: 256,
        h: 92,
        fillHex: '1E293B',
        strokeHex: '334155',
        paragraphs: [
          { text: 'ZERO PEER LEAKS', sizePt: 11, colorHex: '38BDF8', bold: true },
          { text: 'Strict L0 -> L1 -> L2 DAG', sizePt: 14, colorHex: 'E2E8F0' }
        ]
      }),
      makePptxShape({
        id: 5,
        name: 'Pill2',
        x: 344,
        y: 332,
        w: 256,
        h: 92,
        fillHex: '1E293B',
        strokeHex: '334155',
        paragraphs: [
          { text: 'HOVER-REVEAL RAILS', sizePt: 11, colorHex: '4ADE80', bold: true },
          { text: 'Floating Glass Drawer + Pin', sizePt: 14, colorHex: 'E2E8F0' }
        ]
      }),
      makePptxShape({
        id: 6,
        name: 'Pill3',
        x: 624,
        y: 332,
        w: 272,
        h: 92,
        fillHex: '1E293B',
        strokeHex: '334155',
        paragraphs: [
          { text: 'PURE ESM OOXML', sizePt: 11, colorHex: 'C084FC', bold: true },
          { text: 'Worker PPTX, XLSX & Archive', sizePt: 14, colorHex: 'E2E8F0' }
        ]
      })
    ].join('')
  )

  const slide2 = makePptxSlide(
    'F8FAFC',
    [
      makePptxShape({
        id: 2,
        name: 'Header',
        x: 56,
        y: 20,
        w: 848,
        h: 102,
        paragraphs: [
          { text: '01 · Core Workbench Modules', sizePt: 26, colorHex: '0F172A', bold: true },
          {
            text: 'Import only the component subpaths your host application needs.',
            sizePt: 14,
            colorHex: '64748B'
          }
        ]
      }),
      makePptxShape({
        id: 3,
        name: 'CardTabGroup',
        x: 56,
        y: 130,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'TabGroup', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'Detached TabBar & TabViewport, 3-way menus, preview tabs, and optional @dnd-kit.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: '@jeryfan/kumi/tab-group', sizePt: 12, colorHex: '2563EB', bold: true }
        ]
      }),
      makePptxShape({
        id: 4,
        name: 'CardPanelGroup',
        x: 492,
        y: 130,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'PanelGroup', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'Bento auto-grid, Split <-> Grouped, 5-zone dock compass, portal pool & Undo/Redo.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: '@jeryfan/kumi/panel-group', sizePt: 12, colorHex: '0891B2', bold: true }
        ]
      }),
      makePptxShape({
        id: 5,
        name: 'CardFileViewer',
        x: 56,
        y: 324,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'FileViewer Shell', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'Two-stage loading, floating VS Code Find bar, hover-reveal rails & RFC 3986 sanitizer.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: '@jeryfan/kumi/viewer', sizePt: 12, colorHex: '0D9488', bold: true }
        ]
      }),
      makePptxShape({
        id: 6,
        name: 'CardPlugins',
        x: 492,
        y: 324,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: '8 Optional Viewer Plugins', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'PDF, PPTX, XLSX, DOCX, Markdown, Mermaid, Notebook, and streaming ZIP Archive.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: 'Zero peer leaks in dist/*.d.ts', sizePt: 12, colorHex: '7C3AED', bold: true }
        ]
      })
    ].join('')
  )

  const slide3 = makePptxSlide(
    'FFFFFF',
    [
      makePptxShape({
        id: 2,
        name: 'Header',
        x: 56,
        y: 20,
        w: 848,
        h: 102,
        paragraphs: [
          { text: '02 · Verification & Quality Gates', sizePt: 26, colorHex: '0F172A', bold: true },
          {
            text: 'Every build verifies isolated npm-pack sandboxes with strict TypeScript checking.',
            sizePt: 14,
            colorHex: '64748B'
          }
        ]
      }),
      makePptxShape({
        id: 3,
        name: 'Metric1',
        x: 56,
        y: 132,
        w: 270,
        h: 148,
        fillHex: 'EFF6FF',
        strokeHex: 'BFDBFE',
        paragraphs: [
          { text: '7 / 7', sizePt: 36, colorHex: '1D4ED8', bold: true },
          { text: 'Pack Verification Gates', sizePt: 14, colorHex: '1E3A8A', bold: true },
          { text: 'Node16 + NodeNext + Bundler', sizePt: 12, colorHex: '475569' }
        ]
      }),
      makePptxShape({
        id: 4,
        name: 'Metric2',
        x: 345,
        y: 132,
        w: 270,
        h: 148,
        fillHex: 'ECFEFF',
        strokeHex: 'A5F3FC',
        paragraphs: [
          { text: '0', sizePt: 36, colorHex: '0E7490', bold: true },
          { text: 'Global CSS Resets', sizePt: 14, colorHex: '164E63', bold: true },
          { text: '100% @layer components.kumi', sizePt: 12, colorHex: '475569' }
        ]
      }),
      makePptxShape({
        id: 5,
        name: 'Metric3',
        x: 634,
        y: 132,
        w: 270,
        h: 148,
        fillHex: 'F0FDF4',
        strokeHex: 'BBF7D0',
        paragraphs: [
          { text: '100%', sizePt: 36, colorHex: '15803D', bold: true },
          { text: 'Offline Asset Parity', sizePt: 14, colorHex: '14532D', bold: true },
          { text: 'Zero public CDN dependencies', sizePt: 12, colorHex: '475569' }
        ]
      }),
      makePptxShape({
        id: 6,
        name: 'Summary',
        x: 56,
        y: 312,
        w: 848,
        h: 172,
        fillHex: 'F8FAFC',
        strokeHex: 'E2E8F0',
        paragraphs: [
          { text: 'Interactive Viewer Tips', sizePt: 16, colorHex: '0F172A', bold: true },
          {
            text: '• Hover the left-edge ticks to peek at live slide thumbnails without shifting stage layout.',
            sizePt: 13,
            colorHex: '334155'
          },
          {
            text: '• Click the Grid view button in the toolbar to overview all slides at once.',
            sizePt: 13,
            colorHex: '334155'
          },
          {
            text: '• Expand Speaker notes below to inspect per-slide presenter talking points.',
            sizePt: 13,
            colorHex: '334155'
          }
        ]
      })
    ].join('')
  )

  const slide4 = makePptxSlide(
    'F8FAFC',
    [
      makePptxShape({
        id: 2,
        name: 'Header',
        x: 56,
        y: 20,
        w: 848,
        h: 102,
        paragraphs: [
          {
            text: '03 · Production Readiness Checklist',
            sizePt: 26,
            colorHex: '0F172A',
            bold: true
          },
          {
            text: 'Everything ready for desktop web, Electron, and mobile-responsive hosts.',
            sizePt: 14,
            colorHex: '64748B'
          }
        ]
      }),
      makePptxShape({
        id: 3,
        name: 'Checklist',
        x: 56,
        y: 132,
        w: 848,
        h: 348,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          {
            text: '✓  Floating VS Code-style Find bar with zero content layout shift',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  Hover-reveal left edge ticks & dockable glassmorphic drawers (PDF / PPT / MD)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  Excel-style syntax-highlighted Formula Bar & active cell navigation (XLSX)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  Scoped thin custom scrollbars and flush nested PanelGroup card corners',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  Full Tailwind CSS v4 @theme bridge, dark mode, compact density & RTL support',
            sizePt: 15,
            colorHex: '0F172A'
          }
        ]
      })
    ].join('')
  )

  const slides = [
    {
      xml: slide1,
      note: 'Welcome to @jeryfan/kumi: hover the left edge tick strip to preview slide thumbnails or click Pin to dock the sidebar.'
    },
    {
      xml: slide2,
      note: 'Each major component domain stays isolated: shell components never import viewer plugins, and optional peers never leak into core .d.ts.'
    },
    {
      xml: slide3,
      note: 'Try clicking Grid view in the top toolbar to see all 4 slides rendered simultaneously in a responsive grid.'
    },
    {
      xml: slide4,
      note: 'Use ArrowLeft/ArrowRight keys or click Fullscreen for a distraction-free presentation lightbox.'
    }
  ]

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
    )
    .join('\n  ')}
</Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    ${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="9144000" cy="5143500" type="screen16x9"/>
</p:presentation>`

  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n  ')}
</Relationships>`

  const entries: Array<{ readonly path: string; readonly content: string }> = [
    { path: '[Content_Types].xml', content: contentTypes },
    { path: '_rels/.rels', content: rootRels },
    { path: 'ppt/presentation.xml', content: presentationXml },
    { path: 'ppt/_rels/presentation.xml.rels', content: presentationRels }
  ]

  slides.forEach((slide, index) => {
    const num = index + 1
    entries.push({ path: `ppt/slides/slide${num}.xml`, content: slide.xml })
    entries.push({
      path: `ppt/slides/_rels/slide${num}.xml.rels`,
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${num}.xml"/>
</Relationships>`
    })
    entries.push({
      path: `ppt/notesSlides/notesSlide${num}.xml`,
      content: makePptxNotes(slide.note)
    })
  })

  cachedPptx = await zipTextEntries(entries, signal)
  return cachedPptx
}

function xlsxNumCell(ref: string, value: number, style = 0, formula?: string): string {
  return `<c r="${ref}" s="${style}">${formula ? `<f>${escapeXml(formula)}</f>` : ''}<v>${value}</v></c>`
}

/** Build a valid 2-sheet OOXML .xlsx workbook with formulas, <cols> widths, and formatted metrics for SpreadsheetViewer. */
export async function buildKumiXlsxBytes(signal?: AbortSignal): Promise<Uint8Array> {
  if (cachedXlsx) return cachedXlsx

  const sharedStrings = [
    'Subpath',
    'Gzip Budget (kB)',
    'Core Footprint (kB)',
    'Gate Pass Rate',
    'Unit Tests',
    'Updated',
    '@jeryfan/kumi/tab-group',
    '@jeryfan/kumi/tab-group/dnd',
    '@jeryfan/kumi/panel-group',
    '@jeryfan/kumi/viewer',
    '@jeryfan/kumi/viewer/sanitize',
    '@jeryfan/kumi/pdf',
    '@jeryfan/kumi/slides',
    '@jeryfan/kumi/spreadsheet',
    '@jeryfan/kumi/docx',
    '@jeryfan/kumi/archive',
    'Total / Average',
    'Milestone',
    'Components',
    'Verified Specs',
    'Cloud Cost',
    'Wave 0 (Adapters)',
    'Wave 1 (Shell + Viewers)',
    'Wave 2 (Pack Gates)',
    'UX Polish (Rails + Find + Grid)'
  ]

  const sstIndex = new Map(sharedStrings.map((s, i) => [s, i]))
  const strCell = (ref: string, text: string, style = 0): string =>
    `<c r="${ref}" t="s" s="${style}"><v>${sstIndex.get(text) ?? 0}</v></c>`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Bundle Budgets" sheetId="1" r:id="rId1"/>
    <sheet name="Release Telemetry" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="0.0&quot; kB&quot;"/>
    <numFmt numFmtId="165" formatCode="#,##0"/>
    <numFmt numFmtId="166" formatCode="&quot;$&quot;#,##0.00"/>
  </numFmts>
  <cellXfs count="8">
    <xf numFmtId="0"/>
    <xf numFmtId="0"/>
    <xf numFmtId="164"/>
    <xf numFmtId="10"/>
    <xf numFmtId="165"/>
    <xf numFmtId="164"/>
    <xf numFmtId="14"/>
    <xf numFmtId="166"/>
  </cellXfs>
</styleSheet>`

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join('')}
</sst>`

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="30"/>
    <col min="2" max="3" width="18"/>
    <col min="4" max="5" width="15"/>
    <col min="6" max="6" width="14"/>
  </cols>
  <sheetData>
    <row r="1">${strCell('A1', 'Subpath', 1)}${strCell('B1', 'Gzip Budget (kB)', 1)}${strCell('C1', 'Core Footprint (kB)', 1)}${strCell('D1', 'Gate Pass Rate', 1)}${strCell('E1', 'Unit Tests', 1)}${strCell('F1', 'Updated', 1)}</row>
    <row r="2">${strCell('A2', '@jeryfan/kumi/tab-group')}${xlsxNumCell('B2', 12.4, 2)}${xlsxNumCell('C2', 6.8, 2)}${xlsxNumCell('D2', 1.0, 3)}${xlsxNumCell('E2', 36, 4)}${xlsxNumCell('F2', 46378, 6)}</row>
    <row r="3">${strCell('A3', '@jeryfan/kumi/tab-group/dnd')}${xlsxNumCell('B3', 4.2, 2)}${xlsxNumCell('C3', 0.0, 2)}${xlsxNumCell('D3', 1.0, 3)}${xlsxNumCell('E3', 9, 4)}${xlsxNumCell('F3', 46378, 6)}</row>
    <row r="4">${strCell('A4', '@jeryfan/kumi/panel-group')}${xlsxNumCell('B4', 16.2, 2)}${xlsxNumCell('C4', 9.4, 2)}${xlsxNumCell('D4', 1.0, 3)}${xlsxNumCell('E4', 34, 4)}${xlsxNumCell('F4', 46378, 6)}</row>
    <row r="5">${strCell('A5', '@jeryfan/kumi/viewer')}${xlsxNumCell('B5', 18.6, 2)}${xlsxNumCell('C5', 10.2, 2)}${xlsxNumCell('D5', 1.0, 3)}${xlsxNumCell('E5', 42, 4)}${xlsxNumCell('F5', 46378, 6)}</row>
    <row r="6">${strCell('A6', '@jeryfan/kumi/viewer/sanitize')}${xlsxNumCell('B6', 3.1, 2)}${xlsxNumCell('C6', 2.4, 2)}${xlsxNumCell('D6', 1.0, 3)}${xlsxNumCell('E6', 18, 4)}${xlsxNumCell('F6', 46378, 6)}</row>
    <row r="7">${strCell('A7', '@jeryfan/kumi/pdf')}${xlsxNumCell('B7', 9.8, 2)}${xlsxNumCell('C7', 0.0, 2)}${xlsxNumCell('D7', 1.0, 3)}${xlsxNumCell('E7', 14, 4)}${xlsxNumCell('F7', 46378, 6)}</row>
    <row r="8">${strCell('A8', '@jeryfan/kumi/slides')}${xlsxNumCell('B8', 11.4, 2)}${xlsxNumCell('C8', 0.0, 2)}${xlsxNumCell('D8', 1.0, 3)}${xlsxNumCell('E8', 16, 4)}${xlsxNumCell('F8', 46378, 6)}</row>
    <row r="9">${strCell('A9', '@jeryfan/kumi/spreadsheet')}${xlsxNumCell('B9', 14.8, 2)}${xlsxNumCell('C9', 0.0, 2)}${xlsxNumCell('D9', 1.0, 3)}${xlsxNumCell('E9', 22, 4)}${xlsxNumCell('F9', 46378, 6)}</row>
    <row r="10">${strCell('A10', '@jeryfan/kumi/docx')}${xlsxNumCell('B10', 5.6, 2)}${xlsxNumCell('C10', 0.0, 2)}${xlsxNumCell('D10', 1.0, 3)}${xlsxNumCell('E10', 10, 4)}${xlsxNumCell('F10', 46378, 6)}</row>
    <row r="11">${strCell('A11', '@jeryfan/kumi/archive')}${xlsxNumCell('B11', 6.4, 2)}${xlsxNumCell('C11', 0.0, 2)}${xlsxNumCell('D11', 1.0, 3)}${xlsxNumCell('E11', 12, 4)}${xlsxNumCell('F11', 46378, 6)}</row>
    <row r="12">${strCell('A12', 'Total / Average', 1)}${xlsxNumCell('B12', 102.5, 5, 'SUM(B2:B11)')}${xlsxNumCell('C12', 2.9, 5, 'AVERAGE(C2:C11)')}${xlsxNumCell('D12', 1.0, 3, 'AVERAGE(D2:D11)')}${xlsxNumCell('E12', 213, 4, 'SUM(E2:E11)')}${xlsxNumCell('F12', 46378, 6)}</row>
  </sheetData>
</worksheet>`

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="30"/>
    <col min="2" max="4" width="16"/>
  </cols>
  <sheetData>
    <row r="1">${strCell('A1', 'Milestone', 1)}${strCell('B1', 'Components', 1)}${strCell('C1', 'Verified Specs', 1)}${strCell('D1', 'Cloud Cost', 1)}</row>
    <row r="2">${strCell('A2', 'Wave 0 (Adapters)')}${xlsxNumCell('B2', 5, 4)}${xlsxNumCell('C2', 24, 4)}${xlsxNumCell('D2', 0, 7)}</row>
    <row r="3">${strCell('A3', 'Wave 1 (Shell + Viewers)')}${xlsxNumCell('B3', 11, 4)}${xlsxNumCell('C3', 146, 4)}${xlsxNumCell('D3', 0, 7)}</row>
    <row r="4">${strCell('A4', 'Wave 2 (Pack Gates)')}${xlsxNumCell('B4', 11, 4)}${xlsxNumCell('C4', 155, 4)}${xlsxNumCell('D4', 0, 7)}</row>
    <row r="5">${strCell('A5', 'UX Polish (Rails + Find + Grid)')}${xlsxNumCell('B5', 11, 4)}${xlsxNumCell('C5', 213, 4)}${xlsxNumCell('D5', 0, 7)}</row>
  </sheetData>
</worksheet>`

  cachedXlsx = await zipTextEntries(
    [
      { path: '[Content_Types].xml', content: contentTypes },
      { path: '_rels/.rels', content: rootRels },
      { path: 'xl/workbook.xml', content: workbookXml },
      { path: 'xl/_rels/workbook.xml.rels', content: workbookRels },
      { path: 'xl/styles.xml', content: stylesXml },
      { path: 'xl/sharedStrings.xml', content: sharedStringsXml },
      { path: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
      { path: 'xl/worksheets/sheet2.xml', content: sheet2Xml }
    ],
    signal
  )
  return cachedXlsx
}

/** Build a valid styled OOXML .docx architecture memo for DocxViewer. */
export async function buildKumiDocxBytes(signal?: AbortSignal): Promise<Uint8Array> {
  if (cachedDocx) return cachedDocx

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Inter" w:hAnsi="Inter"/><w:sz w:val="22"/><w:color w:val="1E293B"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="280" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="42"/><w:color w:val="0F172A"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="220" w:after="90"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="0F172A"/></w:rPr></w:style>
</w:styles>`

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>@jeryfan/kumi Design Specification</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="20"/></w:rPr><w:t>Shadow DOM Isolated DOCX Preview · External Tracker Stripping Enabled</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Isolation Guarantees</w:t></w:r></w:p>
    <w:p><w:r><w:t>DocxViewer pre-inspects every ZIP package before passing bytes to docx-preview, strips external image relationships to eliminate tracking pixels, and renders styles strictly inside a Shadow Root so host CSS is never polluted.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>2. Interactive Shell Integration</w:t></w:r></w:p>
    <w:p><w:r><w:t>Because FileViewer automatically drops its outer border inside PanelGroup cards, DOCX, PDF, PPTX, and XLSX documents sit completely flush inside resizable Bento panes.</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`

  cachedDocx = await zipTextEntries(
    [
      { path: '[Content_Types].xml', content: contentTypes },
      { path: '_rels/.rels', content: rels },
      { path: 'word/_rels/document.xml.rels', content: docRels },
      { path: 'word/styles.xml', content: styles },
      { path: 'word/document.xml', content: documentXml }
    ],
    signal
  )
  return cachedDocx
}
