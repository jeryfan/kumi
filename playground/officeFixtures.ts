// Pure in-memory Beacon PDF, PPTX, XLSX, and DOCX fixture builders for workspace previews (playground-only).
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
      'Beacon Platform - Metering & Billing Architecture',
      '0.97 0.98 0.99'
    ),
    pdfText(48, 785, 'F1', 10, `${sectionLabel}   |   Cycle 18 Technical Spec`, '0.64 0.72 0.82'),
    pdfLine(48, 48, 547, 48),
    pdfText(48, 32, 'F1', 9, 'Beacon Engineering | Internal Architecture Spec', '0.45 0.51 0.60'),
    pdfText(506, 32, 'F1', 9, `Page ${pageNum} / 3`, '0.45 0.51 0.60')
  ]
}

/** Build a valid 3-page PDF 1.4 Uint8Array detailing Beacon's event ingestion, rollup, and billing architecture. */
export function buildBeaconPdfBytes(): Uint8Array {
  if (cachedPdf) return cachedPdf

  const page1 = [
    ...buildPdfHeader(1, 'Section 1 - Ingestion & Rollup Pipeline'),
    pdfText(48, 724, 'F2', 20, '1. Event Ingestion to Ledger Pipeline'),
    pdfText(
      48,
      700,
      'F1',
      11,
      'Beacon decouples high-throughput API event ingestion from financial ledger reconciliation so',
      '0.20 0.25 0.33'
    ),
    pdfText(
      48,
      684,
      'F1',
      11,
      'customer traffic bursts never degrade billing accuracy or invoice settlement latency:',
      '0.20 0.25 0.33'
    ),
    pdfRect(48, 560, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(48, 658, 240, 4, '0.15 0.39 0.92'),
    pdfText(62, 634, 'F2', 13, 'Edge Ingest API'),
    pdfText(62, 616, 'F1', 10, 'Authenticates ingest-only keys,', '0.28 0.33 0.41'),
    pdfText(62, 602, 'F1', 10, 'enforces rate limits & queues batches.', '0.28 0.33 0.41'),
    pdfText(62, 578, 'F3', 9.5, 'POST /v1/events | P99 38 ms', '0.11 0.31 0.85'),

    pdfRect(307, 560, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(307, 658, 240, 4, '0.03 0.57 0.70'),
    pdfText(321, 634, 'F2', 13, 'UTC Rollup Worker'),
    pdfText(321, 616, 'F1', 10, '24h Idempotency-Key deduplication', '0.28 0.33 0.41'),
    pdfText(321, 602, 'F1', 10, 'into hourly and UTC daily buckets.', '0.28 0.33 0.41'),
    pdfText(321, 578, 'F3', 9.5, 'Zero double-billing | ENG-205', '0.03 0.57 0.70'),

    pdfRect(48, 438, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(48, 536, 240, 4, '0.05 0.58 0.53'),
    pdfText(62, 512, 'F2', 13, 'Quota Alert Engine'),
    pdfText(62, 494, 'F1', 10, 'Evaluates 75%, 90% and 100%', '0.28 0.33 0.41'),
    pdfText(62, 480, 'F1', 10, 'thresholds with cooldown suppression.', '0.28 0.33 0.41'),
    pdfText(62, 456, 'F3', 9.5, 'Webhook & email | ENG-204', '0.05 0.58 0.53'),

    pdfRect(307, 438, 240, 102, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfRect(307, 536, 240, 4, '0.49 0.23 0.93'),
    pdfText(321, 512, 'F2', 13, 'Billing Reconciler'),
    pdfText(321, 494, 'F1', 10, 'Syncs tiered overages & seats', '0.28 0.33 0.41'),
    pdfText(321, 480, 'F1', 10, 'to Stripe with DLQ replay support.', '0.28 0.33 0.41'),
    pdfText(321, 456, 'F3', 9.5, 'Stripe webhooks | ENG-201', '0.49 0.23 0.93'),

    pdfRect(48, 326, 499, 86, '0.94 0.97 1.00', '0.75 0.86 0.99'),
    pdfText(64, 386, 'F2', 12, 'Cycle 18 Review Guide', '0.11 0.31 0.85'),
    pdfText(
      64,
      366,
      'F1',
      10.5,
      'Use the document outline to jump between sections or press Cmd/Ctrl+F to search',
      '0.12 0.23 0.54'
    ),
    pdfText(
      64,
      348,
      'F1',
      10.5,
      'for "Idempotency", "Stripe", "SAML", or "ENG-201" across all specification pages.',
      '0.12 0.23 0.54'
    )
  ].join('\n')

  const page2 = [
    ...buildPdfHeader(2, 'Section 2 - Security, Auth & Exports'),
    pdfText(48, 724, 'F2', 20, '2. Reliability & Enterprise Security'),
    pdfText(48, 696, 'F2', 13, '2.1 Scoped API Keys & SAML 2.0 SSO'),
    pdfText(
      48,
      676,
      'F1',
      11,
      'Role-based API keys separate ingest-only telemetry collectors from read-only analytics tokens',
      '0.20 0.25 0.33'
    ),
    pdfText(
      48,
      660,
      'F1',
      11,
      '(ENG-206). Okta and Entra ID SAML assertions allow +/- 60s clock-skew tolerance (ENG-203).',
      '0.20 0.25 0.33'
    ),
    pdfText(48, 622, 'F2', 13, '2.2 Production Guardrails'),
    pdfRect(48, 476, 499, 130, '0.97 0.98 0.99', '0.80 0.84 0.89'),
    pdfText(64, 580, 'F2', 11, '1. Stripe Webhook Idempotency & Dead-Letter Queue (ENG-201)'),
    pdfText(
      76,
      564,
      'F1',
      10,
      'Processed Stripe event IDs persist with a 7-day TTL; failed deliveries back off and route to DLQ.',
      '0.28 0.33 0.41'
    ),
    pdfText(64, 540, 'F2', 11, '2. Chunked Streaming CSV Exports (ENG-202)'),
    pdfText(
      76,
      524,
      'F1',
      10,
      'Streams 2,000-row cursor batches with RFC 4180 quoting, holding worker RSS at 41 MB for 250k rows.',
      '0.28 0.33 0.41'
    ),
    pdfText(64, 500, 'F2', 11, '3. Expand-and-Contract Ledger Migrations'),
    pdfText(
      76,
      484,
      'F1',
      10,
      'All usage ledger indexes are created concurrently with throttled 5,000-row backfill windows.',
      '0.28 0.33 0.41'
    )
  ].join('\n')

  const rows: readonly (readonly [string, string, string, string])[] = [
    ['Edge Ingest API', 'us-central1 + europe-west1', 'P99 38 ms', '99.98%'],
    ['UTC Rollup Worker', 'Hourly + Daily buckets', '0 drift', 'HEALTHY'],
    ['Streaming CSV Export', '250k row benchmark', '41 MB RSS', 'VERIFIED'],
    ['Billing Reconciler', 'Stripe webhook ledger', '0 DLQ', 'HEALTHY']
  ]

  const page3Lines: string[] = [
    ...buildPdfHeader(3, 'Section 3 - Service SLO Matrix'),
    pdfText(48, 724, 'F2', 20, '3. Cycle 18 Operational SLO Matrix'),
    pdfText(
      48,
      698,
      'F1',
      11,
      'Synthetic probes monitor ingestion, rollup freshness, export memory, and invoice reconciliation continuously.',
      '0.20 0.25 0.33'
    ),
    pdfRect(48, 644, 499, 30, '0.94 0.96 0.98', '0.80 0.84 0.89'),
    pdfText(60, 655, 'F2', 10.5, 'Service'),
    pdfText(218, 655, 'F2', 10.5, 'Scope'),
    pdfText(374, 655, 'F2', 10.5, 'Observed'),
    pdfText(470, 655, 'F2', 10.5, 'Status')
  ]

  rows.forEach((row, idx) => {
    const y = 612 - idx * 32
    page3Lines.push(
      pdfRect(48, y, 499, 32, idx % 2 === 0 ? '1 1 1' : '0.98 0.99 1', '0.85 0.88 0.92'),
      pdfText(60, y + 11, 'F3', 9.5, row[0]),
      pdfText(218, y + 11, 'F1', 10, row[1], '0.20 0.25 0.33'),
      pdfText(374, y + 11, 'F1', 10, row[2], '0.20 0.25 0.33'),
      pdfText(470, y + 11, 'F2', 10, row[3], '0.08 0.50 0.24')
    )
  })

  page3Lines.push(
    pdfRect(48, 430, 499, 64, '0.94 0.99 0.96', '0.73 0.97 0.82'),
    pdfText(64, 470, 'F2', 12, 'Cycle 18 Production Readiness Approved', '0.08 0.50 0.24'),
    pdfText(
      64,
      450,
      'F1',
      10.5,
      'Canary rollout gates: 10% -> 50% -> 100% with automated rollback if 5xx exceeds 0.5%.',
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
    '<< /Title (1. Ingestion & Rollup Pipeline) /Parent 12 0 R /Next 14 0 R /Dest [6 0 R /Fit] >>'
  objects[14] =
    '<< /Title (2. Security, Auth & Exports) /Parent 12 0 R /Prev 13 0 R /Next 15 0 R /Dest [8 0 R /Fit] >>'
  objects[15] =
    '<< /Title (3. Service SLO Matrix) /Parent 12 0 R /Prev 14 0 R /Dest [10 0 R /Fit] >>'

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

/** Build a valid 4-slide 16:9 OOXML .pptx deck for Beacon's Q4 product and revenue review. */
export async function buildBeaconPptxBytes(signal?: AbortSignal): Promise<Uint8Array> {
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
          {
            text: 'Beacon Q4 Product & Revenue Review',
            sizePt: 36,
            colorHex: 'F8FAFC',
            bold: true
          },
          {
            text: 'Metered API Billing, Usage Threshold Alerts & Enterprise Scale',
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
          { text: 'OCTOBER MRR', sizePt: 11, colorHex: '38BDF8', bold: true },
          { text: '$58.5k (+11.7% MoM)', sizePt: 15, colorHex: 'E2E8F0' }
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
          { text: 'ACTIVE BILLABLE ORGS', sizePt: 11, colorHex: '4ADE80', bold: true },
          { text: '159 Orgs · $367.92 ARPU', sizePt: 15, colorHex: 'E2E8F0' }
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
          { text: 'INGEST AVAILABILITY', sizePt: 11, colorHex: 'C084FC', bold: true },
          { text: '99.98% · 38 ms P99', sizePt: 15, colorHex: 'E2E8F0' }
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
          {
            text: '01 · Cycle 18 Engineering Deliverables',
            sizePt: 26,
            colorHex: '0F172A',
            bold: true
          },
          {
            text: 'Zero-leakage billing reliability, low-memory exports, and enterprise access controls.',
            sizePt: 14,
            colorHex: '64748B'
          }
        ]
      }),
      makePptxShape({
        id: 3,
        name: 'CardWebhook',
        x: 56,
        y: 130,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'Stripe Webhook Idempotency', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: '7-day processed event ledger, exponential backoff retry worker, and dead-letter queue replay.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: 'ENG-201 · Owner: Kenji Sato', sizePt: 12, colorHex: '2563EB', bold: true }
        ]
      }),
      makePptxShape({
        id: 4,
        name: 'CardCsv',
        x: 492,
        y: 130,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'Streaming CSV Exports', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: '2,000-row cursor generator keeps worker peak RSS at 41 MB for 250k+ usage records.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: 'ENG-202 · Owner: Priya Nair', sizePt: 12, colorHex: '0891B2', bold: true }
        ]
      }),
      makePptxShape({
        id: 5,
        name: 'CardAlerts',
        x: 56,
        y: 324,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'Quota Threshold Alerts', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'Proactive webhook and email alerts at 75%, 90%, and 100% monthly quota with cooldowns.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: 'ENG-204 · Owner: Maya Lin', sizePt: 12, colorHex: '0D9488', bold: true }
        ]
      }),
      makePptxShape({
        id: 6,
        name: 'CardScopes',
        x: 492,
        y: 324,
        w: 412,
        h: 170,
        fillHex: 'FFFFFF',
        strokeHex: 'CBD5E1',
        paragraphs: [
          { text: 'Role-Scoped API Keys', sizePt: 18, colorHex: '0F172A', bold: true },
          {
            text: 'Dedicated ingest-only credentials for edge collectors and read-only tokens for BI tooling.',
            sizePt: 13,
            colorHex: '475569'
          },
          { text: 'ENG-206 · Shipped in Cycle 18', sizePt: 12, colorHex: '7C3AED', bold: true }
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
          { text: '02 · Q4 Growth & Unit Economics', sizePt: 26, colorHex: '0F172A', bold: true },
          {
            text: 'Consistent expansion across Growth and Enterprise metered plans from July to October.',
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
          { text: '$58.5k', sizePt: 34, colorHex: '1D4ED8', bold: true },
          { text: 'October Recurring MRR', sizePt: 14, colorHex: '1E3A8A', bold: true },
          { text: 'Up from $42.0k in July (+39%)', sizePt: 12, colorHex: '475569' }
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
          { text: '41 MB', sizePt: 34, colorHex: '0E7490', bold: true },
          { text: 'Peak Export Worker RSS', sizePt: 14, colorHex: '164E63', bold: true },
          { text: 'Down 97% from 1.4 GB buffered', sizePt: 12, colorHex: '475569' }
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
          { text: '$65.3k', sizePt: 34, colorHex: '15803D', bold: true },
          { text: 'Projected Nov MRR', sizePt: 14, colorHex: '14532D', bold: true },
          { text: '11.7% avg MoM growth model', sizePt: 12, colorHex: '475569' }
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
          { text: 'Active Pricing Tier Structure', sizePt: 16, colorHex: '0F172A', bold: true },
          {
            text: '• Starter: $49/mo · 100k included events · $4.50 per 10k overage · $12/seat',
            sizePt: 13,
            colorHex: '334155'
          },
          {
            text: '• Growth: $249/mo · 500k included events · $3.20 per 10k overage · $18/seat',
            sizePt: 13,
            colorHex: '334155'
          },
          {
            text: '• Enterprise: $1,190/mo · 2.5M included events · $1.90 per 10k overage · $24/seat',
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
            text: '03 · Cycle 19 Enterprise Priorities',
            sizePt: 26,
            colorHex: '0F172A',
            bold: true
          },
          {
            text: 'Upcoming roadmap focus for multi-seat contracts, SSO hardening, and regional resilience.',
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
            text: '✓  Hybrid per-seat + metered overage invoice line items with transparent unit math (ENG-208)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  SAML SSO +/- 60s clock-skew tolerance across Okta & Entra ID tenants (ENG-203)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  UTC-anchored daily rollup boundary patch & November usage backfill (ENG-205)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  WCAG AA dark-mode contrast audit for embedded customer billing widgets (ENG-207)',
            sizePt: 15,
            colorHex: '0F172A'
          },
          {
            text: '✓  Multi-region canary failover drill across us-central1 and europe-west1 clusters',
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
      note: 'Q4 executive snapshot: October MRR reached $58.5k across 159 active orgs while maintaining 99.98% ingest uptime.'
    },
    {
      xml: slide2,
      note: 'Walk through Cycle 18 engineering wins: Stripe webhook DLQ replay (ENG-201), streaming CSV exports (ENG-202), and role-scoped API keys (ENG-206).'
    },
    {
      xml: slide3,
      note: 'Highlight the 97% memory reduction on large enterprise exports and review Starter, Growth, and Enterprise overage economics.'
    },
    {
      xml: slide4,
      note: 'Align Product and Engineering on Cycle 19 priorities, starting with hybrid invoice line items (ENG-208) and UTC rollup backfill (ENG-205).'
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

/** Build a valid 2-sheet OOXML .xlsx workbook with Beacon pricing tiers, active accounts, and MRR forecast. */
export async function buildBeaconXlsxBytes(signal?: AbortSignal): Promise<Uint8Array> {
  if (cachedXlsx) return cachedXlsx

  const sharedStrings = [
    'Plan Tier',
    'Base Monthly ($)',
    'Included Events',
    'Overage / 10k ($)',
    'Seat Price ($)',
    'Active Orgs',
    'Est. Monthly Base ($)',
    'Starter',
    'Growth',
    'Enterprise',
    'Total / Average',
    'Month',
    'MRR ($)',
    'ARPU ($)',
    'MoM Growth',
    '2026-07',
    '2026-08',
    '2026-09',
    '2026-10',
    '2026-11 (Projected)'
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
    <sheet name="Pricing Tiers" sheetId="1" r:id="rId1"/>
    <sheet name="MRR Forecast" sheetId="2" r:id="rId2"/>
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
    <numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/>
    <numFmt numFmtId="165" formatCode="#,##0"/>
    <numFmt numFmtId="166" formatCode="0.0%"/>
  </numFmts>
  <cellXfs count="5">
    <xf numFmtId="0"/>
    <xf numFmtId="0"/>
    <xf numFmtId="164"/>
    <xf numFmtId="165"/>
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
    <col min="1" max="1" width="18"/>
    <col min="2" max="5" width="18"/>
    <col min="6" max="7" width="20"/>
  </cols>
  <sheetData>
    <row r="1">${strCell('A1', 'Plan Tier', 1)}${strCell('B1', 'Base Monthly ($)', 1)}${strCell('C1', 'Included Events', 1)}${strCell('D1', 'Overage / 10k ($)', 1)}${strCell('E1', 'Seat Price ($)', 1)}${strCell('F1', 'Active Orgs', 1)}${strCell('G1', 'Est. Monthly Base ($)', 1)}</row>
    <row r="2">${strCell('A2', 'Starter')}${xlsxNumCell('B2', 49, 2)}${xlsxNumCell('C2', 100000, 3)}${xlsxNumCell('D2', 4.5, 2)}${xlsxNumCell('E2', 12, 2)}${xlsxNumCell('F2', 84, 3)}${xlsxNumCell('G2', 4116, 2, 'B2*F2')}</row>
    <row r="3">${strCell('A3', 'Growth')}${xlsxNumCell('B3', 249, 2)}${xlsxNumCell('C3', 500000, 3)}${xlsxNumCell('D3', 3.2, 2)}${xlsxNumCell('E3', 18, 2)}${xlsxNumCell('F3', 59, 3)}${xlsxNumCell('G3', 14691, 2, 'B3*F3')}</row>
    <row r="4">${strCell('A4', 'Enterprise')}${xlsxNumCell('B4', 1190, 2)}${xlsxNumCell('C4', 2500000, 3)}${xlsxNumCell('D4', 1.9, 2)}${xlsxNumCell('E4', 24, 2)}${xlsxNumCell('F4', 16, 3)}${xlsxNumCell('G4', 19040, 2, 'B4*F4')}</row>
    <row r="5">${strCell('A5', 'Total / Average', 1)}${xlsxNumCell('B5', 496, 2, 'AVERAGE(B2:B4)')}${xlsxNumCell('C5', 3100000, 3, 'SUM(C2:C4)')}${xlsxNumCell('D5', 3.2, 2, 'AVERAGE(D2:D4)')}${xlsxNumCell('E5', 18, 2, 'AVERAGE(E2:E4)')}${xlsxNumCell('F5', 159, 3, 'SUM(F2:F4)')}${xlsxNumCell('G5', 37847, 2, 'SUM(G2:G4)')}</row>
  </sheetData>
</worksheet>`

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="22"/>
    <col min="2" max="5" width="16"/>
  </cols>
  <sheetData>
    <row r="1">${strCell('A1', 'Month', 1)}${strCell('B1', 'Active Orgs', 1)}${strCell('C1', 'MRR ($)', 1)}${strCell('D1', 'ARPU ($)', 1)}${strCell('E1', 'MoM Growth', 1)}</row>
    <row r="2">${strCell('A2', '2026-07')}${xlsxNumCell('B2', 118, 3)}${xlsxNumCell('C2', 42000, 2)}${xlsxNumCell('D2', 355.93, 2, 'C2/B2')}${xlsxNumCell('E2', 0, 4)}</row>
    <row r="3">${strCell('A3', '2026-08')}${xlsxNumCell('B3', 131, 3)}${xlsxNumCell('C3', 46800, 2)}${xlsxNumCell('D3', 357.25, 2, 'C3/B3')}${xlsxNumCell('E3', 0.114, 4, '(C3-C2)/C2')}</row>
    <row r="4">${strCell('A4', '2026-09')}${xlsxNumCell('B4', 144, 3)}${xlsxNumCell('C4', 51900, 2)}${xlsxNumCell('D4', 360.42, 2, 'C4/B4')}${xlsxNumCell('E4', 0.109, 4, '(C4-C3)/C3')}</row>
    <row r="5">${strCell('A5', '2026-10')}${xlsxNumCell('B5', 159, 3)}${xlsxNumCell('C5', 58500, 2)}${xlsxNumCell('D5', 367.92, 2, 'C5/B5')}${xlsxNumCell('E5', 0.127, 4, '(C5-C4)/C4')}</row>
    <row r="6">${strCell('A6', '2026-11 (Projected)')}${xlsxNumCell('B6', 176, 3)}${xlsxNumCell('C6', 65345, 2, 'C5*1.117')}${xlsxNumCell('D6', 371.28, 2, 'C6/B6')}${xlsxNumCell('E6', 0.117, 4, '(C6-C5)/C5')}</row>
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

/** Build a valid styled OOXML .docx enterprise billing and security memo for Beacon. */
export async function buildBeaconDocxBytes(signal?: AbortSignal): Promise<Uint8Array> {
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
    <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Beacon Enterprise Billing &amp; Security Memo</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="20"/></w:rPr><w:t>Cycle 18 Customer Readiness · Prepared by Maya Lin &amp; Kenji Sato</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Hybrid Per-Seat &amp; Metered Invoicing</w:t></w:r></w:p>
    <w:p><w:r><w:t>Enterprise contracts split monthly statements into three transparent line items: platform base fee ($1,190/mo with 2.5M included events), active team seats ($24/seat), and metered overage units billed at $1.90 per 10,000 events. Every invoice sync is protected by Stripe event-ID idempotency and dead-letter replay (ENG-201).</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>2. Enterprise Identity &amp; Scoped Access</w:t></w:r></w:p>
    <w:p><w:r><w:t>SAML 2.0 integrations for Okta and Microsoft Entra ID now permit +/- 60 seconds of assertion clock skew (ENG-203) to eliminate intermittent sign-in rejections. Organizations can further isolate telemetry pipelines with dedicated ingest-only API keys alongside read-only analytics tokens (ENG-206).</w:t></w:r></w:p>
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
