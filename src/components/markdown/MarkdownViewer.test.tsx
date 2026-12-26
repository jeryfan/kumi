// Unit tests for MarkdownViewer and markdownViewerPlugin (GFM, footnotes, outline rail, callbacks, and XSS sanitization).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { DEFAULT_MARKDOWN_VIEWER_LABELS, MarkdownViewer, markdownViewerPlugin } from './index.js'

afterEach(() => {
  cleanup()
})

describe('MarkdownViewer', () => {
  it('renders GFM tables, task lists, footnotes, and heading anchors linked to ViewerOutlineRail', () => {
    const markdown = [
      '# Architecture Overview',
      '',
      'See footnote[^1] for details.',
      '',
      '## Checklist',
      '',
      '- [x] Core shell',
      '- [ ] Plugins',
      '',
      '| Name | Value |',
      '| ---- | ----- |',
      '| Kumi | Fast  |',
      '',
      '[^1]: Footnote explanation text.'
    ].join('\n')

    const { container } = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="README.md" showOutline />
    )

    // Headings get instance-scoped slug IDs and populate ViewerOutlineRail inside the rail slot.
    const h1 = container.querySelector('h1[data-heading-slug="architecture-overview"]')
    const h2 = container.querySelector('h2[data-heading-slug="checklist"]')
    expect(h1?.textContent).toBe('Architecture Overview')
    expect(h1?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-architecture-overview$/)
    expect(h2?.textContent).toBe('Checklist')
    expect(h2?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-checklist$/)

    // Collapsed left-edge tick strip opens the floating Outline rail without shifting content.
    const railTrigger = screen.getByRole('button', {
      name: 'Show navigation sidebar: Outline'
    })
    expect(railTrigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(railTrigger)

    const outlineNav = screen.getByRole('navigation', { name: 'Outline' })
    expect(outlineNav.textContent).toContain('Architecture Overview')
    expect(outlineNav.textContent).toContain('Checklist')

    const railAside = container.querySelector('[data-slot="rail"]')
    expect(railAside?.getAttribute('data-rail-mode')).toBe('floating')
    expect(railAside?.hasAttribute('data-open')).toBe(true)

    const outlineBtn = screen.getByRole('button', { name: 'Checklist' })
    fireEvent.click(outlineBtn)
    expect(outlineBtn.getAttribute('aria-current')).toBe('location')

    // Docking pins the rail side-by-side.
    fireEvent.click(screen.getByRole('button', { name: 'Dock sidebar' }))
    expect(railAside?.getAttribute('data-rail-mode')).toBe('docked')

    // GFM table & read-only task checkboxes
    expect(container.querySelector('table')).not.toBeNull()
    const checkboxes = container.querySelectorAll('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]?.hasAttribute('disabled')).toBe(true)
    expect(checkboxes[0]?.hasAttribute('checked')).toBe(true)

    // Footnote reference + footnotes section
    expect(container.querySelector('a[data-footnote-ref="1"]')).not.toBeNull()
    expect(container.querySelector('section.kumi-markdown-footnotes')?.textContent).toContain(
      'Footnote explanation text.'
    )
  })

  it('delegates highlightCode, renderMath, and renderCodeBlock callbacks while sanitizing all HTML output', () => {
    const markdown = [
      'Inline math: $E = mc^2$',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```ts',
      'const x = 1',
      '```',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '<script>alert(1)</script><a href="javascript:alert(2)">Bad</a><img src=x onerror=alert(3)>'
    ].join('\n')

    const highlightCode = vi.fn(
      (code: string, lang: string) =>
        `<span class="tok-${lang}">${code}</span><script>evil()</script>`
    )
    const renderMath = vi.fn(
      (expr: string, displayMode: boolean) =>
        `<span data-display="${displayMode ? 'block' : 'inline'}">${expr}</span><img src=x onerror=alert(9)>`
    )

    const { container } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        highlightCode={highlightCode}
        renderMath={renderMath}
        renderCodeBlock={({ code, lang }) =>
          lang === 'mermaid' ? (
            <div data-testid="delegated-mermaid">{`MERMAID:${code.trim()}`}</div>
          ) : null
        }
      />
    )

    expect(highlightCode).toHaveBeenCalledWith('const x = 1', 'ts')
    expect(renderMath).toHaveBeenCalledWith('E = mc^2', false)
    expect(renderMath).toHaveBeenCalledWith('a^2 + b^2 = c^2', true)
    expect(screen.getByTestId('delegated-mermaid').textContent).toBe('MERMAID:graph TD; A-->B;')

    // All XSS payloads from Markdown and callbacks must be stripped.
    expect(container.querySelector('script')).toBeNull()
    expect(container.innerHTML.toLowerCase()).not.toContain('onerror')
    expect(container.innerHTML.toLowerCase()).not.toContain('javascript:')
  })

  it('integrates with FileViewer via markdownViewerPlugin() and toggles raw source view', () => {
    const registry = createViewerRegistry().use(markdownViewerPlugin())
    const { container } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'guide.md',
          source: { kind: 'text', text: '# Hello World\n\nBody text.' }
        }}
      />
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Hello World' })).toBeTruthy()
    // Outline rail is off by default for Markdown unless showOutline is opted in.
    expect(container.querySelector('[data-slot="rail"]')).toBeNull()
    expect(container.querySelector('[data-slot="rail-trigger"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }))
    expect(screen.getByText(/# Hello World/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show rendered' })).toBeTruthy()
  })

  it('omits the rail slot when Markdown contains no headings even with showOutline enabled', () => {
    const { container } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: 'Plain paragraph without any heading.' }}
        name="notes.md"
        showOutline
      />
    )

    expect(container.textContent).toContain('Plain paragraph without any heading.')
    expect(container.querySelector('[data-slot="rail"]')).toBeNull()
  })

  it('preserves literal [^1] inside fenced code blocks and inline code while converting prose footnotes', () => {
    const markdown = [
      'Prose reference[^1] and inline `[^1]` example.',
      '',
      '```md',
      'Fenced literal [^1] stays plain text.',
      '```',
      '',
      '[^1]: Real footnote definition.'
    ].join('\n')

    const { container } = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="footnotes.md" />
    )

    const footnoteRefs = container.querySelectorAll('a[data-footnote-ref="1"]')
    expect(footnoteRefs).toHaveLength(1)
    expect(container.querySelector('code')?.textContent).toBe('[^1]')
    expect(container.querySelector('pre code')?.textContent).toContain('Fenced literal [^1]')
    expect(container.querySelector('pre a[data-footnote-ref]')).toBeNull()
  })

  it('jumps to outline heading after clicking an outline item while in Source mode (P1-7)', () => {
    const scrollSpy = vi.fn()
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollSpy

    try {
      const markdown = '# Intro\n\nSome text.\n\n## Deep Section\n\nMore details.'
      const { container } = render(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="outline-source.md"
          showOutline
          defaultViewMode="source"
        />
      )

      expect(container.querySelector('[data-slot="markdown-source"]')).not.toBeNull()
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Show navigation sidebar: Outline'
        })
      )
      fireEvent.click(screen.getByRole('button', { name: 'Deep Section' }))

      expect(container.querySelector('[data-slot="markdown-viewer"]')).not.toBeNull()
      expect(scrollSpy).toHaveBeenCalledTimes(1)
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('omits .kumi-markdown-* classes inside compiled HTML when unstyled=true (P1-7)', () => {
    const markdown = [
      'Inline $a+b$ and footnote[^1].',
      '',
      '$$',
      'c^2',
      '$$',
      '',
      '```js',
      'const n = 1',
      '```',
      '',
      '[^1]: Note body.'
    ].join('\n')

    const { container } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        name="unstyled.md"
        unstyled
        renderMath={(expr) => `<span>${expr}</span>`}
      />
    )

    expect(container.innerHTML).not.toContain('kumi-markdown-')
    expect(container.querySelector('a[data-footnote-ref="1"]')).not.toBeNull()
  })

  it('tracks fence delimiter characters in extractFootnotes and assigns unique IDs to repeated footnote refs (P2)', () => {
    const markdown = [
      'First ref[^1] and second ref[^1].',
      '',
      '```md',
      '~~~',
      '[^fake]: Inside backtick fence after tilde line.',
      '```',
      '',
      '[^1]: Real shared footnote.'
    ].join('\n')

    const { container } = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="fences.md" />
    )

    // Mismatched ~~~ inside ``` fence must NOT close the fence prematurely.
    expect(container.querySelector('pre code')?.textContent).toContain('[^fake]: Inside backtick')
    expect(container.querySelector('[id$="-fn-fake"]')).toBeNull()

    // Repeated references to [^1] get distinct instance-scoped DOM IDs.
    const refs = Array.from(container.querySelectorAll('a[data-footnote-ref="1"]'))
    expect(refs).toHaveLength(2)
    expect(refs[0]?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-fnref-1$/)
    expect(refs[1]?.id).toBe(`${refs[0]?.id}-2`)
  })

  it('decodes HTML entities in outline labels, resets activeHeadingId on source switch, and keeps Find match count synced across rendered & source modes without mutating custom blocks', () => {
    const md1 = [
      '# Q&A &mdash; Overview',
      '',
      'Alpha Q&A paragraph.',
      '',
      '```custom',
      'Alpha inside custom block',
      '```'
    ].join('\n')
    const md2 = '# Second Doc\n\nFresh content.'

    const { container, rerender } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: md1 }}
        name="qa.md"
        showOutline
        renderCodeBlock={({ code, lang }) =>
          lang === 'custom' ? <div data-testid="custom-blk">{code}</div> : null
        }
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Outline' }))
    const qaHeadingBtn = screen.getByRole('button', {
      name: 'Q&A \u2014 Overview'
    })
    expect(qaHeadingBtn).toBeTruthy()
    fireEvent.click(qaHeadingBtn)
    expect(qaHeadingBtn.getAttribute('aria-current')).toBe('location')

    // Find "Q&A" in rendered mode: matches heading + body = 2 actual DOM marks, never desynced by &amp;.
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), {
      target: { value: 'Q&A' }
    })
    expect(screen.getByText('1 / 2')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(2)

    // Find "Alpha" must highlight rendered HTML without mutating React-managed custom block text nodes.
    fireEvent.change(screen.getByPlaceholderText('Find...'), {
      target: { value: 'Alpha' }
    })
    expect(screen.getByText('1 / 1')).toBeTruthy()
    expect(screen.getByTestId('custom-blk').querySelector('mark')).toBeNull()

    // Switch to Source mode -> declarative React marks highlight both occurrences cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }))
    expect(screen.getByText('1 / 2')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(2)

    // Switching resolvedSource resets activeHeadingId.
    rerender(<MarkdownViewer source={{ kind: 'text', text: md2 }} name="second.md" showOutline />)
    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Outline' }))
    const secondHeadingBtn = screen.getByRole('button', { name: 'Second Doc' })
    expect(secondHeadingBtn.getAttribute('aria-current')).toBeNull()
  })

  it('supports custom labels overrides for showSource and showRendered toolbar actions', () => {
    render(
      <MarkdownViewer
        source={{ kind: 'text', text: '# Custom Labels\n\nBody.' }}
        name="custom.md"
        labels={{ showSource: 'View raw', showRendered: 'View preview' }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'View raw' }))
    expect(screen.getByRole('button', { name: 'View preview' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'View preview' }))
    expect(screen.getByRole('button', { name: 'View raw' })).toBeTruthy()
  })

  it('aligns heading slugs containing hyphens and spaces with markdownRenderer slugifyHeading', () => {
    const markdown = [
      '# Phase 1 - Architecture',
      '',
      '## Phase 1 - Architecture',
      '',
      '### - Edge Cases -',
      '',
      '### ---'
    ].join('\n')

    const { container } = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="slugs.md" showOutline />
    )

    const h1 = container.querySelector('h1')
    const h2 = container.querySelector('h2')
    const h3s = container.querySelectorAll('h3')

    expect(h1?.getAttribute('data-heading-slug')).toBe('phase-1-architecture')
    expect(h1?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-phase-1-architecture$/)
    expect(h2?.getAttribute('data-heading-slug')).toBe('phase-1-architecture-1')
    expect(h2?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-phase-1-architecture-1$/)
    expect(h3s[0]?.getAttribute('data-heading-slug')).toBe('edge-cases')
    expect(h3s[0]?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-edge-cases$/)
    expect(h3s[1]?.getAttribute('data-heading-slug')).toBe('section')
    expect(h3s[1]?.id).toMatch(/^kumi-md-[a-zA-Z0-9_-]+-h-section$/)
  })

  it('scopes heading, footnote, and raw HTML DOM IDs across multiple instances with zero collisions and working navigation', () => {
    const scrolledTargets: Element[] = []
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function mockScrollIntoView() {
      scrolledTargets.push(this)
    }

    try {
      const markdown = [
        '# Shared Title',
        '',
        'Jump to [Details](#details) and read note[^1] plus repeat[^1] and [custom](#custom-anchor).',
        '',
        '<span id="custom-anchor">Anchored</span>',
        '',
        '## Details',
        '',
        'Body content.',
        '',
        '[^1]: Footnote body.'
      ].join('\n')

      const { container } = render(
        <div>
          <div data-testid="viewer-a">
            <MarkdownViewer source={{ kind: 'text', text: markdown }} name="a.md" showOutline />
          </div>
          <div data-testid="viewer-b">
            <MarkdownViewer source={{ kind: 'text', text: markdown }} name="b.md" showOutline />
          </div>
        </div>
      )

      const viewerA = screen.getByTestId('viewer-a')
      const viewerB = screen.getByTestId('viewer-b')

      // Every single rendered DOM ID across both MarkdownViewer instances must be globally unique.
      const allIds = Array.from(
        container.querySelectorAll('[data-slot="markdown-viewer"] [id]')
      ).map((el) => el.id)
      expect(allIds.length).toBeGreaterThanOrEqual(12)
      expect(new Set(allIds).size).toBe(allIds.length)

      // Heading IDs and internal #details hrefs stay strictly scoped to their own instance.
      const h2A = viewerA.querySelector('h2[data-heading-slug="details"]')
      const h2B = viewerB.querySelector('h2[data-heading-slug="details"]')
      expect(h2A?.id).toBeTruthy()
      expect(h2B?.id).toBeTruthy()
      expect(h2A?.id).not.toBe(h2B?.id)

      const internalLinkB = within(viewerB).getByRole('link', { name: 'Details' })
      expect(internalLinkB.getAttribute('href')).toBe(`#${h2B?.id}`)

      const customSpanB = viewerB.querySelector('span[id$="-id-custom-anchor"]')
      const customLinkB = within(viewerB).getByRole('link', { name: 'custom' })
      expect(customSpanB?.id).toBeTruthy()
      expect(customLinkB.getAttribute('href')).toBe(`#${customSpanB?.id}`)

      // Footnote refs and backrefs in instance B point strictly to instance B's scoped targets.
      const fnRefsB = viewerB.querySelectorAll('a[data-footnote-ref="1"]')
      const fnItemB = viewerB.querySelector('li[id$="-fn-1"]')
      const fnBackrefB = viewerB.querySelector('a[data-footnote-backref="1"]')
      expect(fnRefsB).toHaveLength(2)
      expect(fnItemB?.id).toBeTruthy()
      expect(fnRefsB[0]?.getAttribute('href')).toBe(`#${fnItemB?.id}`)
      expect(fnBackrefB?.getAttribute('href')).toBe(`#${fnRefsB[0]?.id}`)

      // Open outline in instance B and verify clicking outline item scrolls instance B's heading.
      fireEvent.click(
        within(viewerB).getByRole('button', { name: 'Show navigation sidebar: Outline' })
      )
      const outlineBtnB = within(viewerB).getByRole('button', { name: 'Details' })
      fireEvent.click(outlineBtnB)
      expect(outlineBtnB.getAttribute('aria-current')).toBe('location')
      expect(scrolledTargets.at(-1)).toBe(h2B)

      // Clicking footnote ref & backref inside instance B scrolls strictly to instance B's elements.
      if (fnRefsB[0]) fireEvent.click(fnRefsB[0])
      expect(scrolledTargets.at(-1)).toBe(fnItemB)
      if (fnBackrefB) fireEvent.click(fnBackrefB)
      expect(scrolledTargets.at(-1)).toBe(fnRefsB[0])

      // Clicking internal heading link updates active heading and scrolls instance B's h2.
      fireEvent.click(internalLinkB)
      expect(scrolledTargets.at(-1)).toBe(h2B)
      expect(outlineBtnB.getAttribute('aria-current')).toBe('location')
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('tracks active scoped heading on container scroll when outline is shown', async () => {
    const markdown = '# First Heading\n\nParagraph.\n\n## Second Heading\n\nMore text.'
    const { container } = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="scroll.md" showOutline />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Outline' }))
    const scrollRoot = container.querySelector('[data-slot="markdown-viewer"]')
    const h1 = container.querySelector('h1')
    const h2 = container.querySelector('h2')
    expect(scrollRoot).not.toBeNull()
    expect(h1).not.toBeNull()
    expect(h2).not.toBeNull()
    if (!scrollRoot || !h1 || !h2) return

    Object.defineProperty(scrollRoot, 'clientHeight', { value: 400, configurable: true })
    vi.spyOn(scrollRoot, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 400,
      left: 0,
      right: 600,
      width: 600,
      height: 400,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
    vi.spyOn(h1, 'getBoundingClientRect').mockReturnValue({
      top: -120,
      bottom: -90,
      left: 0,
      right: 600,
      width: 600,
      height: 30,
      x: 0,
      y: -120,
      toJSON: () => ({})
    })
    vi.spyOn(h2, 'getBoundingClientRect').mockReturnValue({
      top: 10,
      bottom: 40,
      left: 0,
      right: 600,
      width: 600,
      height: 30,
      x: 0,
      y: 10,
      toJSON: () => ({})
    })

    fireEvent.scroll(scrollRoot)
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Second Heading' }).getAttribute('aria-current')
      ).toBe('location')
    })
  })

  it('wraps tables in .kumi-markdown-table-wrap without display: block on <table> and preserves unstyled semantics', () => {
    const markdown = [
      '| Col A | Col B |',
      '| ----- | ----- |',
      '| One   | Two   |',
      '',
      '<table><thead><tr><th>Raw</th></tr></thead><tbody><tr><td>Cell</td></tr></tbody></table>'
    ].join('\n')

    const styled = render(
      <MarkdownViewer source={{ kind: 'text', text: markdown }} name="tables.md" />
    )
    const wrappers = styled.container.querySelectorAll('.kumi-markdown-table-wrap > table')
    expect(wrappers).toHaveLength(2)

    const headless = render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        name="tables-unstyled.md"
        unstyled
      />
    )
    expect(headless.container.innerHTML).not.toContain('kumi-markdown-')
    expect(
      headless.container.querySelectorAll('[data-slot="markdown-table-wrap"] > table')
    ).toHaveLength(2)

    const css = readFileSync(resolve(process.cwd(), 'src/components/markdown/markdown.css'), 'utf8')
    const tableRuleMatch = /\.kumi-markdown-prose\s+table\s*\{([^}]*)\}/.exec(css)
    expect(tableRuleMatch).not.toBeNull()
    expect(tableRuleMatch?.[1]).not.toMatch(/display\s*:\s*block/i)
    expect(css).toMatch(/\.kumi-markdown-table-wrap\s*\{[^}]*overflow-x\s*:\s*auto/i)
    expect(css).toMatch(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i)
    expect(css).toMatch(/\.kumi-markdown-prose\s+a:focus-visible/i)
    expect(css).toMatch(/\.kumi-markdown-codeblock-copy:focus-visible/i)
  })

  it('uses instant scroll behavior when prefers-reduced-motion: reduce is active and smooth otherwise', () => {
    const scrollSpy = vi.fn()
    const origScrollIntoView = Element.prototype.scrollIntoView
    const origMatchMedia = window.matchMedia
    Element.prototype.scrollIntoView = scrollSpy

    let reducedMotion = true
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    })

    try {
      const markdown = '# Top\n\nSee [Bottom](#bottom).\n\n## Bottom\n\nDone.'
      render(
        <MarkdownViewer source={{ kind: 'text', text: markdown }} name="motion.md" showOutline />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Outline' }))
      fireEvent.click(screen.getByRole('button', { name: 'Bottom' }))
      expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: 'auto', block: 'start' })

      fireEvent.click(screen.getByRole('link', { name: 'Bottom' }))
      expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: 'auto', block: 'start' })

      reducedMotion = false
      fireEvent.click(screen.getByRole('button', { name: 'Top' }))
      expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'start' })
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: origMatchMedia
      })
    }
  })

  it('degrades gracefully to safe escaped fallback rendering when highlightCode, renderMath, or renderCodeBlock throw', () => {
    const markdown = [
      'Inline math: $a < b$',
      '',
      '$$',
      '<script>alert(1)</script> + c',
      '$$',
      '',
      '```ts',
      'const safe = "<img src=x onerror=alert(2)>"',
      '```',
      '',
      '> ```js',
      '> const nested = 42',
      '> ```'
    ].join('\n')

    const throwingHighlight = vi.fn(() => {
      throw new Error('highlighter crashed')
    })
    const throwingMath = vi.fn(() => {
      throw new Error('katex crashed')
    })
    const throwingCodeBlock = vi.fn(() => {
      throw new Error('custom block crashed')
    })

    const { container } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        name="resilient.md"
        highlightCode={throwingHighlight}
        renderMath={throwingMath}
        renderCodeBlock={throwingCodeBlock}
      />
    )

    expect(throwingHighlight).toHaveBeenCalled()
    expect(throwingMath).toHaveBeenCalled()
    expect(throwingCodeBlock).toHaveBeenCalled()

    // Viewer stays mounted with escaped fallback text and zero injected scripts.
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('a < b')
    expect(container.textContent).toContain('<script>alert(1)</script> + c')
    expect(container.querySelector('pre code')?.textContent).toContain(
      'const safe = "<img src=x onerror=alert(2)>"'
    )
    expect(container.querySelector('blockquote pre code')?.textContent).toContain(
      'const nested = 42'
    )
  })

  it('forwards all MarkdownViewerLabels overrides including Outline, Copy code, Copied, Copy failed, Back to reference, and Footnotes', async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'))
    const origClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    try {
      const markdown = [
        '# ![](https://example.com/banner.png)',
        '',
        'Text with footnote[^1].',
        '',
        '```js',
        'console.log(1)',
        '```',
        '',
        '[^1]: Custom note text.'
      ].join('\n')

      render(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="localized.md"
          showOutline
          labels={{
            showSource: 'Raw MD',
            showRendered: 'Rendered MD',
            outline: 'Contents',
            copyCode: 'Copy snippet',
            copiedCode: 'Snippet copied',
            copyFailed: 'Could not copy',
            footnotes: 'Endnotes',
            backToReference: 'Jump back',
            section: (idx) => `Part ${idx}`
          }}
        />
      )

      expect(DEFAULT_MARKDOWN_VIEWER_LABELS.outline).toBe('Outline')
      expect(DEFAULT_MARKDOWN_VIEWER_LABELS.copyCode).toBe('Copy code')
      expect(DEFAULT_MARKDOWN_VIEWER_LABELS.footnotes).toBe('Footnotes')
      expect(DEFAULT_MARKDOWN_VIEWER_LABELS.backToReference).toBe('Back to reference')

      // Outline trigger, nav aria-label, and fallback unnamed heading label
      fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Contents' }))
      expect(screen.getByRole('navigation', { name: 'Contents' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Part 1' })).toBeTruthy()

      // Footnotes section and backref link labels
      expect(screen.getByRole('region', { name: 'Endnotes' })).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Jump back' })).toBeTruthy()

      // Code copy button custom labels for idle, copied, and failed states
      const copyBtn = screen.getByRole('button', { name: 'Copy snippet' })
      fireEvent.click(copyBtn)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Snippet copied' })).toBeTruthy()
      })

      fireEvent.click(copyBtn)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Could not copy' })).toBeTruthy()
      })
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true
      })
    }
  })

  it('supports controlled viewMode + onViewModeChange and uncontrolled onViewModeChange', () => {
    const scrollSpy = vi.fn()
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollSpy

    try {
      const markdown = '# Controlled\n\n## Target\n\nBody text.'
      const onViewModeChange = vi.fn()

      const { container, rerender } = render(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="controlled.md"
          showOutline
          viewMode="rendered"
          onViewModeChange={onViewModeChange}
        />
      )

      // Clicking toggle in controlled mode notifies host without mutating mode internally.
      fireEvent.click(screen.getByRole('button', { name: 'Show source' }))
      expect(onViewModeChange).toHaveBeenCalledTimes(1)
      expect(onViewModeChange).toHaveBeenLastCalledWith('source')
      expect(container.querySelector('[data-slot="markdown-viewer"]')).not.toBeNull()
      expect(container.querySelector('[data-slot="markdown-source"]')).toBeNull()

      // Host switches controlled viewMode to 'source'.
      rerender(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="controlled.md"
          showOutline
          viewMode="source"
          onViewModeChange={onViewModeChange}
        />
      )
      expect(container.querySelector('[data-slot="markdown-source"]')).not.toBeNull()

      // Clicking an outline item in controlled source mode asks host to switch to 'rendered'.
      fireEvent.click(screen.getByRole('button', { name: 'Show navigation sidebar: Outline' }))
      fireEvent.click(screen.getByRole('button', { name: 'Target' }))
      expect(onViewModeChange).toHaveBeenLastCalledWith('rendered')
      expect(container.querySelector('[data-slot="markdown-source"]')).not.toBeNull()

      // Once host grants viewMode='rendered', deferred heading scroll flushes cleanly.
      rerender(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="controlled.md"
          showOutline
          viewMode="rendered"
          onViewModeChange={onViewModeChange}
        />
      )
      expect(container.querySelector('[data-slot="markdown-viewer"]')).not.toBeNull()
      expect(scrollSpy).toHaveBeenCalledTimes(1)

      // Uncontrolled mode also fires onViewModeChange while updating internally.
      const uncontrolledChange = vi.fn()
      cleanup()
      render(
        <MarkdownViewer
          source={{ kind: 'text', text: markdown }}
          name="uncontrolled.md"
          defaultViewMode="rendered"
          onViewModeChange={uncontrolledChange}
        />
      )
      fireEvent.click(screen.getByRole('button', { name: 'Show source' }))
      expect(uncontrolledChange).toHaveBeenCalledWith('source')
      expect(screen.getByRole('button', { name: 'Show rendered' })).toBeTruthy()
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('copies code blocks honestly via copyTextToClipboard and never fakes Copied when clipboard fails or is unavailable', async () => {
    const origClipboard = navigator.clipboard
    const codeSnippet = 'const answer = 42\nconsole.log(answer)'
    const markdown = ['```ts', codeSnippet, '```'].join('\n')

    try {
      // 1. Clipboard unavailable -> must NOT show Copied state.
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true
      })

      render(<MarkdownViewer source={{ kind: 'text', text: markdown }} name="copy.md" />)
      const copyBtn = screen.getByRole('button', { name: 'Copy code' })
      fireEvent.click(copyBtn)

      await waitFor(() => {
        expect(copyBtn.getAttribute('data-copy-failed')).toBe('true')
      })
      expect(copyBtn.getAttribute('data-copied')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()

      // 2. Clipboard rejects -> must NOT show Copied state; subsequent success flips honestly.
      const writeText = vi
        .fn()
        .mockRejectedValueOnce(new Error('Permission denied'))
        .mockResolvedValueOnce(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true
      })

      fireEvent.click(copyBtn)
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(1)
        expect(copyBtn.getAttribute('data-copy-failed')).toBe('true')
      })
      expect(copyBtn.getAttribute('data-copied')).toBeNull()

      fireEvent.click(copyBtn)
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(2)
        expect(copyBtn.getAttribute('data-copied')).toBe('true')
      })
      expect(writeText).toHaveBeenLastCalledWith(codeSnippet)
      expect(copyBtn.getAttribute('data-copy-failed')).toBeNull()
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true
      })
    }
  })

  it('preserves MathML tags and safe KaTeX layout inline styles in renderMath while stripping XSS vectors and blocking raw markdown <math>', () => {
    const markdown = [
      'Formula: $E = mc^2$',
      '',
      'Raw untrusted math: <math><mi>dropped</mi><script>alert(1)</script></math>'
    ].join('\n')

    const katexOutput = [
      '<span class="katex">',
      '<span class="katex-mathml">',
      '<math xmlns="http://www.w3.org/1998/Math/MathML" display="inline">',
      '<semantics>',
      '<mrow><msup><mi>E</mi><mn>2</mn></msup><mo>=</mo><mfrac><msqrt><mi>a</mi></msqrt><msub><mi>b</mi><mn>1</mn></msub></mfrac><mtable><mtr><mtd><mi>x</mi></mtd></mtr></mtable></mrow>',
      '<annotation encoding="application/x-tex">E^2 = \\frac{\\sqrt{a}}{b_1}</annotation>',
      '</semantics>',
      '</math>',
      '</span>',
      '<span class="katex-html" aria-hidden="true" onclick="alert(2)">',
      '<span class="strut" style="height: 0.8641em; vertical-align: -0.05em; width: 2em; top: -0.1em; left: 0.2em; margin-right: 0.05em; padding-left: 0.1em; border-bottom-width: 0.04em; font-size: 1.2em; display: inline-block; position: relative; min-width: 1em; transform: scaleY(1.1);"></span>',
      '<span class="evil" style="background: url(https://evil.test/x); width: expression(alert(3)); position: fixed; left: 0; top: 0; height: 1em;">bad-css</span>',
      '<script>evilMath()</script>',
      '<math><mi href="javascript:alert(4)">y</mi></math>',
      '</span>',
      '</span>'
    ].join('')

    const { container } = render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        name="math.md"
        renderMath={() => katexOutput}
      />
    )

    // MathML structure from renderMath is preserved.
    const mathEl = container.querySelector('.katex-mathml math')
    expect(mathEl).not.toBeNull()
    expect(mathEl?.querySelector('semantics')).not.toBeNull()
    expect(mathEl?.querySelector('mrow')).not.toBeNull()
    expect(mathEl?.querySelector('msup')).not.toBeNull()
    expect(mathEl?.querySelector('msub')).not.toBeNull()
    expect(mathEl?.querySelector('mfrac')).not.toBeNull()
    expect(mathEl?.querySelector('msqrt')).not.toBeNull()
    expect(mathEl?.querySelector('mtable mtr mtd')).not.toBeNull()
    expect(mathEl?.querySelector('annotation')?.getAttribute('encoding')).toBe('application/x-tex')

    // Safe KaTeX layout inline styles are preserved.
    const strut = container.querySelector('.strut') as HTMLElement | null // Why: narrowing Element to HTMLElement for inline style checks.
    expect(strut).not.toBeNull()
    const strutStyle = strut?.getAttribute('style') ?? ''
    expect(strutStyle).toContain('vertical-align: -0.05em')
    expect(strutStyle).toContain('height: 0.8641em')
    expect(strutStyle).toContain('margin-right: 0.05em')
    expect(strutStyle).toContain('border-bottom-width: 0.04em')
    expect(strutStyle).toContain('position: relative')
    expect(strutStyle).toContain('transform: scaleY(1.1)')

    // Dangerous CSS (url(), expression(), position: fixed), scripts, on*, and javascript: href are stripped.
    const evilSpan = container.querySelector('.evil')
    const evilStyle = (evilSpan?.getAttribute('style') ?? '').toLowerCase()
    expect(evilStyle).not.toContain('url(')
    expect(evilStyle).not.toContain('expression(')
    expect(evilStyle).not.toContain('fixed')
    expect(evilStyle).toContain('height: 1em')

    expect(container.querySelector('script')).toBeNull()
    expect(container.innerHTML.toLowerCase()).not.toContain('onclick')
    expect(container.innerHTML.toLowerCase()).not.toContain('javascript:')
    // Untrusted raw <math> written directly in Markdown (outside renderMath) remains dropped.
    expect(container.textContent).not.toContain('dropped')
  })

  it('forwards FileViewer labels to ViewerOutlineRail for localized expand/collapse ARIA labels', () => {
    const markdown = '# Section One\n\n## Child A\n\nBody.'
    render(
      <MarkdownViewer
        source={{ kind: 'text', text: markdown }}
        name="i18n-outline.md"
        showOutline
        defaultRailDocked
        labels={{
          outline: 'Inhaltsverzeichnis',
          expandOutlineItem: (label) => `Aufklappen ${label}`,
          collapseOutlineItem: (label) => `Zuklappen ${label}`
        }}
      />
    )

    const collapseBtn = screen.getByRole('button', { name: 'Zuklappen Section One' })
    expect(collapseBtn).toBeTruthy()
    fireEvent.click(collapseBtn)
    expect(screen.getByRole('button', { name: 'Aufklappen Section One' })).toBeTruthy()
  })
})
