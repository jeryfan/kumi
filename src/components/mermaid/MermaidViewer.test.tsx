// Unit tests for MermaidViewer: strict securityLevel, serial render queue, useId cleaning, and SVG XSS sanitization.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  MermaidViewer,
  mermaidViewerPlugin,
  sanitizeMermaidId,
  sanitizeMermaidSvg
} from './index.js'

afterEach(() => {
  cleanup()
  initializeMock.mockReset()
  renderMock.mockReset()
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
})
