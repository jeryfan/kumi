// Unit tests for MermaidViewer: strict securityLevel, serial render queue, useId cleaning, Kumi theme bridging, and SVG XSS sanitization.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'

const { initializeMock, renderMock } = vi.hoisted(() => ({
  initializeMock: vi.fn(),
  renderMock: vi.fn()
}))

vi.mock('mermaid', () => ({
  initialize: initializeMock,
  render: renderMock
}))

import {
  DEFAULT_MERMAID_VIEWER_LABELS,
  MermaidViewer,
  mermaidViewerPlugin,
  sanitizeMermaidId,
  sanitizeMermaidSvg,
  type MermaidViewMode
} from './index.js'

afterEach(() => {
  cleanup()
  initializeMock.mockReset()
  renderMock.mockReset()
  vi.restoreAllMocks()
})

describe('sanitizeMermaidId', () => {
  it('cleans React 19 useId characters («r0», colons) into valid CSS selector IDs', () => {
    const id1 = sanitizeMermaidId('«r0»')
    const id2 = sanitizeMermaidId(':r1a:')
    expect(id1).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
    expect(id2).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
    expect(id1).not.toContain('«')
    expect(id2).not.toContain(':')
  })
})

describe('sanitizeMermaidSvg', () => {
  it('strips scripts, use/animate/set, links/hrefs, on* events, executable foreignObject tags, and dangerous CSS', () => {
    const maliciousSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
      '<style>@import url("https://evil.test/x.css"); .node { fill: #fff; background: url(javascript:alert(2)); marker-end: url(#arrow); }</style>',
      '<script>alert(3)</script>',
      '<use href="#x" xlink:href="https://evil.test/a.svg#b" />',
      '<animate attributeName="x" from="0" to="10" />',
      '<set attributeName="onmouseover" to="alert(4)" />',
      '<a href="javascript:alert(5)" xlink:href="https://evil.test"><text onclick="alert(6)">Node A</text></a>',
      '<foreignObject width="100" height="40"><div onclick="alert(7)"><script>alert(8)</script><iframe src="https://evil.test"></iframe><span>Label B</span></div></foreignObject>',
      '<rect x="0" y="0" width="50" height="20" style="background:url(javascript:alert(9));fill:#123" />',
      '</svg>'
    ].join('')

    const clean = sanitizeMermaidSvg(maliciousSvg)
    expect(clean.toLowerCase()).not.toContain('<script')
    expect(clean.toLowerCase()).not.toContain('<use')
    expect(clean.toLowerCase()).not.toContain('<animate')
    expect(clean.toLowerCase()).not.toContain('<set')
    expect(clean.toLowerCase()).not.toContain('<iframe')
    expect(clean.toLowerCase()).not.toContain('<a ')
    expect(clean.toLowerCase()).not.toContain('href=')
    expect(clean.toLowerCase()).not.toContain('xlink:href')
    expect(clean.toLowerCase()).not.toContain('onload')
    expect(clean.toLowerCase()).not.toContain('onclick')
    expect(clean.toLowerCase()).not.toContain('@import')
    expect(clean.toLowerCase()).not.toContain('javascript:')
    expect(clean).toContain('Node A')
    expect(clean).toContain('Label B')
    expect(clean).toContain('url(#arrow)')
  })

  it('blocks tag breakout inside SVG <style>, CSS comment/escape/entity bypasses, and --!> comments', () => {
    const breakout = sanitizeMermaidSvg(
      '<svg><style><img src=x onerror=alert(1)></style><text>ok</text></svg>'
    )
    expect(breakout.toLowerCase()).not.toContain('<img')
    expect(breakout.toLowerCase()).not.toContain('onerror')
    expect(breakout).toContain('ok')

    const obfuscated = sanitizeMermaidSvg(
      '<svg><style>u/**/rl(https://evil.example/a) @\\69mport "https://evil.example"; #id > g { fill: red; marker-end: url(#arrowhead); }</style><rect style="background:&#117;rl(https://evil.example/b)" /></svg>'
    )
    expect(obfuscated.toLowerCase()).not.toContain('evil.example')
    expect(obfuscated.toLowerCase()).not.toContain('@import')
    expect(obfuscated).toContain('url(#arrowhead)')
    expect(obfuscated).toContain('#id > g { fill: red;')

    const commentBreakout = sanitizeMermaidSvg(
      '<svg><!-- x --!><script>alert(1)</script>--><text>safe</text></svg>'
    )
    expect(commentBreakout.toLowerCase()).not.toContain('<script')
    expect(commentBreakout).toContain('safe')

    const quoteAndImageSet = sanitizeMermaidSvg(
      `<svg><style>a{background:url("https://evil.example/t?x='");b:url(https://evil.example/t?x='1');c:image-set("https://evil.example/t.png" 1x);marker-end:url(#arrowhead);}</style></svg>`
    )
    expect(quoteAndImageSet.toLowerCase()).not.toContain('evil.example')
    expect(quoteAndImageSet.toLowerCase()).not.toContain('image-set')
    expect(quoteAndImageSet).toContain('url(#arrowhead)')

    const scoped = sanitizeMermaidSvg(
      '<svg><style>body { display: none; } #id > g { fill: red; }</style></svg>',
      { scopeSelector: '[data-mermaid-scope="m1"]' }
    )
    expect(scoped).toContain('[data-mermaid-scope="m1"] body { display: none; }')
    expect(scoped).toContain('[data-mermaid-scope="m1"] #id > g { fill: red; }')
  })

  it('sanitizes all SVG <funciri> presentation attributes while preserving #fragment references', () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      '<path fill="url(https://evil.example/fill.svg#p)" stroke="url(\'https://evil.example/stroke.svg#s\')" filter="url(https://evil.example/f.svg#blur)" clip-path="url(https://evil.example/c.svg#clip)" mask="url(https://evil.example/m.svg#mask)" marker-start="url(https://evil.example/ms.svg#a)" marker-mid="url(https://evil.example/mm.svg#b)" marker-end="url(#safe-arrow)" cursor="url(https://evil.example/c.cur), pointer" />',
      '<rect fill="u/**/rl(https://evil.example/comment)" stroke="&#117;rl(https://evil.example/entity)" />',
      '<circle fill="url(#local-grad)" stroke="#2563eb" />',
      '</svg>'
    ].join('')

    const clean = sanitizeMermaidSvg(svg)
    expect(clean.toLowerCase()).not.toContain('evil.example')
    expect(clean).toContain('marker-end="url(#safe-arrow)"')
    expect(clean).toContain('fill="url(#local-grad)"')
    expect(clean).toContain('stroke="#2563eb"')
    expect(clean).toContain('cursor="none, pointer"')
  })

  it('namespaces @keyframes / @-webkit-keyframes and rewrites matching animation references', () => {
    const svg = [
      '<svg><style>',
      '@keyframes kumi-viewer-shimmer { from { opacity: 0; } to { opacity: 1; } }',
      '@-webkit-keyframes dash { to { stroke-dashoffset: 0; } }',
      '.edge { animation: dash 1.5s linear infinite; animation-name: kumi-viewer-shimmer; }',
      '</style><path class="edge" /></svg>'
    ].join('')

    const scoped = sanitizeMermaidSvg(svg, { scopeSelector: '[data-mermaid-scope="m42"]' })
    expect(scoped).not.toContain('@keyframes kumi-viewer-shimmer {')
    expect(scoped).not.toContain('@-webkit-keyframes dash {')
    expect(scoped).toContain('@keyframes kumi-kf-m42-kumi-viewer-shimmer {')
    expect(scoped).toContain('@-webkit-keyframes kumi-kf-m42-dash {')
    expect(scoped).toContain('animation: kumi-kf-m42-dash 1.5s linear infinite')
    expect(scoped).toContain('animation-name: kumi-kf-m42-kumi-viewer-shimmer')
  })

  it('handles self-closing <style/> without swallowing subsequent SVG nodes and closes abrupt <!--> / <!---> comments', () => {
    const selfClosingStyle = sanitizeMermaidSvg(
      '<svg><style/><script>alert(1)</script><text>Visible After Self-Closing Style</text></svg>'
    )
    expect(selfClosingStyle.toLowerCase()).not.toContain('<script')
    expect(selfClosingStyle).toContain('<text>Visible After Self-Closing Style</text>')

    const abruptComment = sanitizeMermaidSvg(
      '<svg><!--><script>alert(1)</script><!---><text>After Abrupt</text></svg>'
    )
    expect(abruptComment.toLowerCase()).not.toContain('<script')
    expect(abruptComment).toContain('<text>After Abrupt</text>')
  })

  it('blocks HTML-entity CSS smuggling inside <svg><style>, sanitizes marker funciri, and drops void tags without wiping foreignObject', () => {
    const smuggledCss = sanitizeMermaidSvg(
      '<svg><style>&#64;import "https://evil.test/x.css"; &commat;import url("https://evil.test/y.css"); .a { background: &#117;rl(https://evil.test/z); fill: &#x75;rl(#safe-fill); }</style><path marker="url(https://evil.test/m.svg#x)" /><path marker="url(#ok-marker)" /></svg>'
    )
    expect(smuggledCss.toLowerCase()).not.toContain('evil.test')
    expect(smuggledCss.toLowerCase()).not.toContain('@import')
    expect(smuggledCss).toContain('url(#safe-fill)')
    expect(smuggledCss).toContain('marker="none"')
    expect(smuggledCss).toContain('marker="url(#ok-marker)"')

    const withVoidInForeignObject = sanitizeMermaidSvg(
      '<svg><foreignObject width="100" height="40"><div><meta charset="utf-8"><link rel="stylesheet" href="x.css"><span>Preserved</span></div></foreignObject></svg>'
    )
    expect(withVoidInForeignObject.toLowerCase()).not.toContain('<meta')
    expect(withVoidInForeignObject.toLowerCase()).not.toContain('<link')
    expect(withVoidInForeignObject).toContain('<span>Preserved</span>')
  })

  it('blocks @layer, @property, and @counter-style at-rules (including nested blocks and hex escapes) and drops unscoped brace-less trailing CSS', () => {
    const dangerousAtRules = sanitizeMermaidSvg(
      [
        '<svg><style>',
        '@layer reset, base;',
        '@layer base { body { display: none; } }',
        '@\\6cayer obfuscated { .leak { color: red; } }',
        '@property --kumi-surface { syntax: "*"; inherits: true; initial-value: red; }',
        '@counter-style spoof { system: cyclic; symbols: "X"; }',
        '.node { fill: #2563eb; }',
        '</style><rect class="node" /></svg>'
      ].join('\n'),
      { scopeSelector: '[data-mermaid-scope="sec1"]' }
    )

    const lower = dangerousAtRules.toLowerCase()
    expect(lower).not.toContain('@layer')
    expect(lower).not.toContain('@property')
    expect(lower).not.toContain('@counter-style')
    expect(lower).not.toContain('display: none')
    expect(lower).not.toContain('--kumi-surface')
    expect(lower).not.toContain('spoof')
    expect(dangerousAtRules).toContain('[data-mermaid-scope="sec1"] .node { fill: #2563eb; }')

    const trailingAndLeading = sanitizeMermaidSvg(
      [
        '<svg><style>',
        '@unknown-statement foo;',
        '} body { opacity: 0; }',
        '.safe { stroke: #111; }',
        '@media screen { trailing-without-braces }',
        '@unscoped-trailing-rule bar;',
        'dangling-selector',
        '</style></svg>'
      ].join('\n'),
      { scopeSelector: '[data-mermaid-scope="sec2"]' }
    )

    expect(trailingAndLeading).not.toContain('@unknown-statement')
    expect(trailingAndLeading).not.toContain('@unscoped-trailing-rule')
    expect(trailingAndLeading).not.toContain('dangling-selector')
    expect(trailingAndLeading).not.toContain('trailing-without-braces')
    expect(trailingAndLeading).not.toContain('@media')
    expect(trailingAndLeading).toContain('[data-mermaid-scope="sec2"] body { opacity: 0; }')
    expect(trailingAndLeading).toContain('[data-mermaid-scope="sec2"] .safe { stroke: #111; }')
  })

  it('enforces a strict safe attribute allowlist across SVG and <foreignObject>, blocking network/scripting attributes like background, poster, src, srcset, and action', () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" preserveAspectRatio="xMidYMid meet" role="img" aria-roledescription="flowchart" data-id="root-1" poster="https://evil.example/p.png" src="https://evil.example/s.svg" background="https://evil.example/bg.png">',
      '<g transform="translate(10, 10)" action="https://evil.example/post" formaction="https://evil.example/form" srcset="https://evil.example/2x.png 2x" ping="https://evil.example/ping" data="https://evil.example/obj">',
      '<path d="M0 0 L10 10" stroke="#111" stroke-dasharray="4 2" marker-end="url(#arrow)" onanimationstart="alert(1)" />',
      '<foreignObject x="0" y="0" width="120" height="60" xlink:href="https://evil.example/fo">',
      '<table xmlns="http://www.w3.org/1999/xhtml" background="https://evil.example/leak.png" class="tbl" dir="ltr" lang="en">',
      '<tbody><tr background="https://evil.example/tr.png">',
      '<td background="https://evil.example/td.png" poster="https://evil.example/td-poster.png" src="https://evil.example/td.png" srcset="https://evil.example/td2x.png 2x" action="https://evil.example/act" formaction="https://evil.example/fa" href="javascript:alert(1)" colspan="2" rowspan="1" align="center" valign="middle" width="100" height="30" title="Cell Title" role="cell" aria-label="Cell A" data-cell="a1" style="color: #141518; background: url(https://evil.example/css-leak.png)">Safe Cell</td>',
      '</tr></tbody></table>',
      '<div xmlns="https://evil.example/bad-ns" tabindex="0" contenteditable="true" id="lbl-1">Label</div>',
      '</foreignObject>',
      '</g>',
      '</svg>'
    ].join('')

    const clean = sanitizeMermaidSvg(svg)
    const lower = clean.toLowerCase()

    expect(lower).not.toContain('evil.example')
    expect(lower).not.toContain('background=')
    expect(lower).not.toContain('poster=')
    expect(lower).not.toContain('src=')
    expect(lower).not.toContain('srcset=')
    expect(lower).not.toContain('action=')
    expect(lower).not.toContain('formaction=')
    expect(lower).not.toContain('ping=')
    expect(lower).not.toContain(' data=')
    expect(lower).not.toContain('href=')
    expect(lower).not.toContain('onanimationstart')
    expect(lower).not.toContain('tabindex=')
    expect(lower).not.toContain('contenteditable=')

    // Valid SVG and foreignObject HTML attributes remain intact.
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(clean).toContain('viewBox="0 0 200 100"')
    expect(clean).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(clean).toContain('aria-roledescription="flowchart"')
    expect(clean).toContain('data-id="root-1"')
    expect(clean).toContain('transform="translate(10, 10)"')
    expect(clean).toContain('stroke-dasharray="4 2"')
    expect(clean).toContain('marker-end="url(#arrow)"')
    expect(clean).toContain('xmlns="http://www.w3.org/1999/xhtml"')
    expect(clean).toContain('colspan="2"')
    expect(clean).toContain('rowspan="1"')
    expect(clean).toContain('align="center"')
    expect(clean).toContain('valign="middle"')
    expect(clean).toContain('title="Cell Title"')
    expect(clean).toContain('role="cell"')
    expect(clean).toContain('aria-label="Cell A"')
    expect(clean).toContain('data-cell="a1"')
    expect(clean).toContain('style="color: #141518; background: none"')
    expect(clean).toContain('id="lbl-1"')
    expect(clean).toContain('Safe Cell')
  })

  it('tracks SVG and foreignObject tag stacks separately, dropping unmatched </svg>, </foreignObject>, and breakout closing tags', () => {
    const leadingBreakout = sanitizeMermaidSvg(
      '</svg><script>alert(1)</script><svg><text>Safe A</text></svg></svg><script>alert(2)</script>'
    )
    expect(leadingBreakout).toBe('<svg><text>Safe A</text></svg>')

    const foreignObjectBreakout = sanitizeMermaidSvg(
      '<svg><foreignObject width="100" height="40"><div></svg><script>alert(3)</script><div class="empty" /><span>Inside FO</span></div></foreignObject></foreignObject><text>After FO</text></svg>'
    )
    expect(foreignObjectBreakout.toLowerCase()).not.toContain('<script')
    expect(foreignObjectBreakout).toBe(
      '<svg><foreignObject width="100" height="40"><div><div class="empty"></div><span>Inside FO</span></div></foreignObject><text>After FO</text></svg>'
    )

    const unmatchedForeignAndNested = sanitizeMermaidSvg(
      '<svg></foreignObject><g><text>Open</svg><foreignObject><div>Outside</div></foreignObject>'
    )
    expect(unmatchedForeignAndNested).toBe('<svg><g><text>Open</text></g></svg>Outside')
  })

  it('sanitizes large inputs with thousands of <script>/<style> blocks and url() calls in linear O(N) time', () => {
    const repeatedScripts = '<script>alert(1)</script>'.repeat(4000)
    const repeatedStyles = '<style>.a { fill: url(#grad); }</style>'.repeat(1000)
    const largeCss = `<style>${'.n{fill:url(#g);stroke:url(https://evil.example/x)}'.repeat(1500)}</style>`
    const hugeSvg = `<svg>${repeatedScripts}${repeatedStyles}${largeCss}<text>Done</text></svg>`

    const startMs = performance.now()
    const clean = sanitizeMermaidSvg(hugeSvg, { scopeSelector: '[data-mermaid-scope="perf"]' })
    const elapsedMs = performance.now() - startMs

    expect(clean.toLowerCase()).not.toContain('<script')
    expect(clean.toLowerCase()).not.toContain('evil.example')
    expect(clean).toContain('<text>Done</text>')
    expect(elapsedMs).toBeLessThan(1500)
  })
})

describe('MermaidViewer serial render queue and integration', () => {
  it('serializes concurrent light and dark renders with securityLevel: strict and no config interleaving', async () => {
    const timeline: string[] = []
    let activeRenders = 0
    let maxConcurrency = 0

    initializeMock.mockImplementation(
      (cfg: { readonly theme?: string; readonly securityLevel?: string }) => {
        expect(cfg.securityLevel).toBe('strict')
        timeline.push(`init:${cfg.theme ?? 'default'}`)
      }
    )

    renderMock.mockImplementation(async (id: string, text: string) => {
      expect(id).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
      activeRenders += 1
      maxConcurrency = Math.max(maxConcurrency, activeRenders)
      timeline.push(`render-start:${text.trim()}`)
      await new Promise((resolve) => setTimeout(resolve, 15))
      timeline.push(`render-end:${text.trim()}`)
      activeRenders -= 1
      return {
        svg: `<svg data-diagram="${text.trim()}"><script>bad()</script><text>${text.trim()}</text></svg>`
      }
    })

    const { container } = render(
      <div>
        <KumiProvider>
          <MermaidViewer source={{ kind: 'text', text: 'graph TD; A-->B;' }} name="light.mmd" />
        </KumiProvider>
        <KumiProvider data-theme="dark">
          <MermaidViewer source={{ kind: 'text', text: 'graph LR; C-->D;' }} name="dark.mmd" />
        </KumiProvider>
      </div>
    )

    await waitFor(() => {
      expect(container.querySelectorAll('[data-slot="mermaid-svg"] svg')).toHaveLength(2)
    })

    // Serial queue guarantees zero concurrency overlap and strict init -> start -> end ordering per diagram.
    expect(maxConcurrency).toBe(1)
    expect(timeline).toEqual([
      'init:default',
      'render-start:graph TD; A-->B;',
      'render-end:graph TD; A-->B;',
      'init:dark',
      'render-start:graph LR; C-->D;',
      'render-end:graph LR; C-->D;'
    ])
    expect(container.querySelector('script')).toBeNull()
  })

  it('supports mermaidViewerPlugin() with source toggle, error reporting, and avoids duplicate SVG IDs in fullscreen', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg id="diagram-unique-svg"><defs><marker id="arrowhead"></marker></defs><text>Diagram OK</text></svg>'
    })
    const registry = createViewerRegistry().use(mermaidViewerPlugin())

    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'flow.mmd',
          source: { kind: 'text', text: 'flowchart LR\n  A --> B' }
        }}
      />
    )

    expect(await screen.findByText('Diagram OK')).toBeTruthy()
    expect(document.querySelectorAll('#diagram-unique-svg')).toHaveLength(1)

    // Opening fullscreen moves SVG ownership to LightboxOverlay so only 1 copy of SVG IDs exists in DOM.
    fireEvent.click(await screen.findByRole('button', { name: 'Fullscreen' }))
    await screen.findByRole('button', { name: 'Exit fullscreen' })
    expect(document.querySelectorAll('#diagram-unique-svg')).toHaveLength(1)
    expect(document.querySelectorAll('#arrowhead')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' }))
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Exit fullscreen' })).toBeNull()
    })
    expect(document.querySelectorAll('#diagram-unique-svg')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Show Mermaid source' }))
    expect(screen.getByText(/flowchart LR/)).toBeTruthy()
  })

  it('replaces percentage width with viewBox pixel dimensions and auto-fits oversized diagrams without resetting manual zoom on theme toggle', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg width="100%" viewBox="0 0 960 420" style="max-width: 960px;"><text>Wide Diagram</text></svg>'
    })

    const { container } = render(
      <KumiProvider data-theme="light">
        <MermaidViewer source={{ kind: 'text', text: 'flowchart LR\n  A --> B' }} name="wide.mmd" />
      </KumiProvider>
    )

    await screen.findByText('Wide Diagram')
    const svg = container.querySelector('[data-slot="mermaid-svg"] svg')
    expect(svg?.getAttribute('width')).toBe('960')
    expect(svg?.getAttribute('height')).toBe('420')

    // Measure initial viewport (512x400 -> usable 480x368) and SVG content (960x420 -> ratio 0.5)
    const viewport = container.querySelector('[data-slot="zoom-viewport"]') as HTMLElement
    const content = container.querySelector('[data-slot="zoom-canvas"]') as HTMLElement
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 512 })
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(content, 'offsetWidth', { configurable: true, value: 960 })
    Object.defineProperty(content, 'offsetHeight', { configurable: true, value: 420 })

    // Re-render a fresh source so autoFit measures the mocked dimensions cleanly.
    const nextResource = {
      name: 'wide-2.mmd',
      source: { kind: 'text' as const, text: 'flowchart LR\n  C --> D' }
    }
    const registry = createViewerRegistry().use(mermaidViewerPlugin())
    const r2 = render(
      <KumiProvider data-theme="light">
        <FileViewer registry={registry} resource={nextResource} />
      </KumiProvider>
    )

    const providerEl = r2.container.querySelector('[data-theme="light"]') as HTMLElement
    await screen.findAllByText('Wide Diagram')
    const vp2 = r2.container.querySelector('[data-slot="zoom-viewport"]') as HTMLElement
    const ct2 = r2.container.querySelector('[data-slot="zoom-canvas"]') as HTMLElement
    Object.defineProperty(vp2, 'clientWidth', { configurable: true, value: 512 })
    Object.defineProperty(vp2, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(ct2, 'offsetWidth', { configurable: true, value: 960 })
    Object.defineProperty(ct2, 'offsetHeight', { configurable: true, value: 420 })

    // Manually zoom in and toggle theme -> theme re-render must preserve manual zoom.
    const zoomInBtn = r2.container.querySelector('[data-slot="zoom-in"]') as HTMLButtonElement
    fireEvent.click(zoomInBtn)
    const afterManualZoom = r2.container.querySelector('[data-slot="zoom-level"]')?.textContent
    expect(afterManualZoom).toBe('125%')

    const renderCountBefore = renderMock.mock.calls.length
    act(() => {
      providerEl.setAttribute('data-theme', 'dark')
    })

    await waitFor(() => {
      expect(renderMock.mock.calls.length).toBeGreaterThan(renderCountBefore)
    })
    expect(r2.container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('125%')
  })

  it('prefers nearer .dark over outer [data-theme="light"] and removes orphaned #d<id> error elements from document.body', async () => {
    const initializedThemes: string[] = []
    initializeMock.mockImplementation((cfg: { readonly theme?: string }) => {
      initializedThemes.push(cfg.theme ?? 'default')
    })

    renderMock.mockImplementationOnce(async (id: string) => {
      const orphan = document.createElement('div')
      orphan.id = `d${id}`
      document.body.appendChild(orphan)
      throw new Error('Syntax error in diagram')
    })

    render(
      <div data-theme="light">
        <div className="dark">
          <MermaidViewer source={{ kind: 'text', text: 'graph TD; broken' }} name="err.mmd" />
        </div>
      </div>
    )

    expect(await screen.findByText(/Syntax error in diagram/)).toBeTruthy()
    expect(initializedThemes).toEqual(['dark'])
    expect(document.querySelector('[id^="dkumi-mermaid-"]')).toBeNull()
  })

  it('bridges Kumi computed CSS tokens into Mermaid base themeVariables in auto mode (light, dark, and live token updates) while keeping explicit themes untouched', async () => {
    const initCalls: Array<{
      readonly theme?: string
      readonly themeVariables?: Readonly<Record<string, unknown>>
    }> = []
    initializeMock.mockImplementation(
      (cfg: {
        readonly theme?: string
        readonly themeVariables?: Readonly<Record<string, unknown>>
      }) => {
        initCalls.push(cfg)
      }
    )
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 240 120"><text>Themed Diagram</text></svg>'
    })

    const activeTokens: Record<string, string> = {
      '--kumi-surface': '#fdfefd',
      '--kumi-surface-subtle': '#eaf2ee',
      '--kumi-border-strong': 'rgba(52, 85, 106, 0.19)',
      '--kumi-fg': '#17232b',
      '--kumi-fg-muted': '#586d78',
      '--kumi-ring': '#4b718a',
      '--kumi-font-sans': 'Inter, sans-serif'
    }

    const originalGetComputedStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt, pseudoElt) => {
      const base = originalGetComputedStyle(elt, pseudoElt)
      return new Proxy(base, {
        get(target, prop, receiver) {
          if (prop === 'getPropertyValue') {
            return (name: string) => activeTokens[name] ?? target.getPropertyValue(name)
          }
          const value = Reflect.get(target, prop, receiver)
          return typeof value === 'function' ? value.bind(target) : value
        }
      })
    })

    const { container, rerender } = render(
      <KumiProvider data-theme="light">
        <MermaidViewer
          source={{ kind: 'text', text: 'flowchart LR\n  A --> B' }}
          name="theme.mmd"
        />
      </KumiProvider>
    )

    expect(await screen.findByText('Themed Diagram')).toBeTruthy()
    expect(initCalls).toHaveLength(1)
    expect(initCalls[0]?.theme).toBe('base')
    expect(initCalls[0]?.themeVariables).toMatchObject({
      darkMode: false,
      background: '#fdfefd',
      mainBkg: '#eaf2ee',
      primaryColor: '#eaf2ee',
      primaryTextColor: '#17232b',
      primaryBorderColor: 'rgba(52, 85, 106, 0.19)',
      secondaryBorderColor: '#4b718a',
      lineColor: '#586d78',
      defaultLinkColor: '#4b718a',
      fontFamily: 'Inter, sans-serif'
    })

    // Updating Kumi CSS tokens + dark scope re-renders Mermaid with dark bridged themeVariables.
    activeTokens['--kumi-surface'] = '#131b1f'
    activeTokens['--kumi-surface-subtle'] = '#1a242a'
    activeTokens['--kumi-fg'] = '#eaf2f4'
    activeTokens['--kumi-ring'] = '#8bbcc4'

    const providerEl = container.querySelector('[data-theme="light"]') as HTMLElement
    act(() => {
      providerEl.setAttribute('data-theme', 'dark')
      providerEl.setAttribute('style', '--kumi-surface: #131b1f;')
    })

    await waitFor(() => {
      expect(initCalls.length).toBeGreaterThanOrEqual(2)
    })
    const darkCall = initCalls.at(-1)
    expect(darkCall?.theme).toBe('base')
    expect(darkCall?.themeVariables).toMatchObject({
      darkMode: true,
      background: '#131b1f',
      primaryColor: '#1a242a',
      primaryTextColor: '#eaf2f4',
      defaultLinkColor: '#8bbcc4'
    })

    // Explicit non-auto theme skips bridged themeVariables.
    rerender(
      <KumiProvider data-theme="dark">
        <MermaidViewer
          theme="forest"
          source={{ kind: 'text', text: 'flowchart LR\n  A --> B' }}
          name="theme.mmd"
        />
      </KumiProvider>
    )

    await waitFor(() => {
      expect(initCalls.at(-1)?.theme).toBe('forest')
    })
    expect(initCalls.at(-1)?.themeVariables).toBeUndefined()
  })

  it('supports controlled viewMode + onViewModeChange without re-rendering Mermaid, plus uncontrolled defaultViewMode', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 200 100"><text>Controlled Diagram</text></svg>'
    })

    const onModeSpy = vi.fn()
    const stableSource = { kind: 'text' as const, text: 'flowchart TD\n  Start --> Finish' }

    function ControlledHarness() {
      const [mode, setMode] = useState<MermaidViewMode>('rendered')
      return (
        <MermaidViewer
          source={stableSource}
          viewMode={mode}
          onViewModeChange={(next) => {
            onModeSpy(next)
            setMode(next)
          }}
        />
      )
    }

    render(<ControlledHarness />)
    expect(await screen.findByText('Controlled Diagram')).toBeTruthy()
    const renderCallsAfterMount = renderMock.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: DEFAULT_MERMAID_VIEWER_LABELS.showSource }))
    expect(onModeSpy).toHaveBeenCalledWith('source')
    expect(screen.getByText(/Start --> Finish/)).toBeTruthy()
    expect(renderMock.mock.calls.length).toBe(renderCallsAfterMount)

    fireEvent.click(
      screen.getByRole('button', { name: DEFAULT_MERMAID_VIEWER_LABELS.showRendered })
    )
    expect(onModeSpy).toHaveBeenCalledWith('rendered')
    expect(screen.getByText('Controlled Diagram')).toBeTruthy()
    expect(renderMock.mock.calls.length).toBe(renderCallsAfterMount)

    cleanup()

    const uncontrolledSpy = vi.fn()
    render(
      <MermaidViewer
        source={stableSource}
        defaultViewMode="source"
        onViewModeChange={uncontrolledSpy}
      />
    )
    expect(await screen.findByText(/Start --> Finish/)).toBeTruthy()
    fireEvent.click(
      screen.getByRole('button', { name: DEFAULT_MERMAID_VIEWER_LABELS.showRendered })
    )
    expect(uncontrolledSpy).toHaveBeenCalledWith('rendered')
    expect(await screen.findByText('Controlled Diagram')).toBeTruthy()
  })

  it('wires custom MermaidViewerLabels and FileViewerLabels across toolbar, regions, and empty-source error state', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 180 90"><text>Labeled Graph</text></svg>'
    })

    const customLabels = {
      showSource: 'View source code',
      showRendered: 'View rendered graph',
      diagram: 'Architecture diagram',
      source: 'Architecture source',
      emptySource: 'Nothing to render here.',
      fullscreen: 'Expand diagram'
    } as const

    render(
      <MermaidViewer source={{ kind: 'text', text: 'graph LR; X-->Y;' }} labels={customLabels} />
    )

    expect(await screen.findByText('Labeled Graph')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Architecture diagram' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Expand diagram' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'View source code' }))
    expect(screen.getByRole('region', { name: 'Architecture source' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'View rendered graph' })).toBeTruthy()

    cleanup()

    render(<MermaidViewer source={{ kind: 'text', text: '   ' }} labels={customLabels} />)
    expect(await screen.findByText('Nothing to render here.')).toBeTruthy()
  })

  it('renders sleek embedded toolbar root contract preserving className/classNames, supports unstyled mode, and includes reduced-motion CSS', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 320 160"><text>Embedded Flow</text></svg>'
    })

    const { container } = render(
      <MermaidViewer
        source={{ kind: 'text', text: 'flowchart LR\n  A --> B' }}
        toolbar="embedded"
        className="host-mermaid"
        classNames={{ root: 'slot-root', toolbar: 'slot-toolbar' }}
      />
    )

    expect(await screen.findByText('Embedded Flow')).toBeTruthy()
    const root = container.querySelector('[data-slot="root"]') as HTMLElement
    expect(root.classList.contains('kumi-viewer')).toBe(true)
    expect(root.classList.contains('kumi-mermaid-root')).toBe(true)
    expect(root.classList.contains('host-mermaid')).toBe(true)
    expect(root.classList.contains('slot-root')).toBe(true)

    const toolbar = container.querySelector('[data-slot="toolbar"]') as HTMLElement
    expect(toolbar.getAttribute('data-variant')).toBe('embedded')
    expect(toolbar.classList.contains('slot-toolbar')).toBe(true)

    // Embedded toolbar controls (zoom, source toggle, fullscreen) remain fully clickable and accessible.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(container.querySelector('[data-slot="zoom-level"]')?.textContent).toBe('125%')
    fireEvent.click(screen.getByRole('button', { name: DEFAULT_MERMAID_VIEWER_LABELS.showSource }))
    expect(screen.getByText(/flowchart LR/)).toBeTruthy()
    fireEvent.click(
      screen.getByRole('button', { name: DEFAULT_MERMAID_VIEWER_LABELS.showRendered })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    expect(await screen.findByRole('button', { name: 'Exit fullscreen' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' }))

    cleanup()

    const headless = render(
      <MermaidViewer
        source={{ kind: 'text', text: 'flowchart LR\n  A --> B' }}
        toolbar="embedded"
        unstyled
        className="headless-mermaid"
      />
    )
    expect(await screen.findByText('Embedded Flow')).toBeTruthy()
    const headlessRoot = headless.container.querySelector('[data-slot="root"]') as HTMLElement
    expect(headlessRoot.classList.contains('headless-mermaid')).toBe(true)
    expect(headlessRoot.getAttribute('data-kumi-scope')).toBeNull()
    const anyKumiClass = Array.from(headless.container.querySelectorAll('*')).some((el) =>
      Array.from(el.classList).some((cls) => cls.startsWith('kumi-'))
    )
    expect(anyKumiClass).toBe(false)

    const css = readFileSync(resolvePath(import.meta.dirname, './mermaid.css'), 'utf8')
    const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(cssWithoutComments).toContain('@media (prefers-reduced-motion: reduce)')
    expect(cssWithoutComments).toContain(
      ".kumi-mermaid-root > .kumi-viewer-toolbar[data-variant='embedded']"
    )
    expect(cssWithoutComments).not.toContain('!important')
  })

  it('forwards custom labels and controlled viewMode options through mermaidViewerPlugin()', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 180 90"><text>Plugin Diagram</text></svg>'
    })

    const onModeChange = vi.fn()
    const registry = createViewerRegistry().use(
      mermaidViewerPlugin({
        defaultViewMode: 'source',
        onViewModeChange: onModeChange,
        labels: {
          showRendered: 'Back to visual',
          source: 'Raw Mermaid DSL'
        }
      })
    )

    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'plugin.mmd',
          source: { kind: 'text', text: 'graph TD\n  P1 --> P2' }
        }}
      />
    )

    expect(await screen.findByRole('region', { name: 'Raw Mermaid DSL' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to visual' }))
    expect(onModeChange).toHaveBeenCalledWith('rendered')
    expect(await screen.findByText('Plugin Diagram')).toBeTruthy()
  })

  it('allows switching to source view when diagram rendering errors and preserves fetched blob source code', async () => {
    const brokenSyntax = 'flowchart TD\n  A --> ???'
    renderMock.mockRejectedValueOnce(new Error('Parse error on line 2'))

    render(
      <MermaidViewer
        source={{ kind: 'blob', blob: new Blob([brokenSyntax], { type: 'text/plain' }) }}
        name="broken.mmd"
      />
    )

    expect(await screen.findByText(/Parse error on line 2/)).toBeTruthy()

    // Toolbar Source toggle remains interactive even when rendering fails so users can inspect broken syntax.
    const showSourceBtn = screen.getByRole('button', { name: 'Show Mermaid source' })
    fireEvent.click(showSourceBtn)
    const sourceRegion = screen.getByRole('region', { name: 'Mermaid source' })
    expect(sourceRegion.textContent).toContain('A --> ???')

    // Switching back returns to the error card.
    fireEvent.click(screen.getByRole('button', { name: 'Show rendered diagram' }))
    expect(screen.getByText(/Parse error on line 2/)).toBeTruthy()
  })

  it('stabilizes inline source props so parent re-renders do not restart Mermaid rendering', async () => {
    renderMock.mockResolvedValue({
      svg: '<svg viewBox="0 0 180 90"><text>Stable Inline</text></svg>'
    })

    const { rerender } = render(
      <MermaidViewer source={{ kind: 'text', text: 'graph LR; A-->B;' }} name="stable.mmd" />
    )
    expect(await screen.findByText('Stable Inline')).toBeTruthy()
    const callsAfterFirst = renderMock.mock.calls.length

    // Re-render with a fresh inline object literal containing identical primitive fields.
    rerender(
      <MermaidViewer source={{ kind: 'text', text: 'graph LR; A-->B;' }} name="stable.mmd" />
    )
    await Promise.resolve()
    expect(renderMock.mock.calls.length).toBe(callsAfterFirst)
  })
})
