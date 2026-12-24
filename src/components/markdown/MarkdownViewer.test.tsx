// Unit tests for MarkdownViewer and markdownViewerPlugin (GFM, footnotes, outline rail, callbacks, and XSS sanitization).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { MarkdownViewer, markdownViewerPlugin } from './index.js'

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

    // Headings get slug IDs and populate ViewerOutlineRail inside the rail slot.
    const h1 = container.querySelector('h1#architecture-overview')
    const h2 = container.querySelector('h2#checklist')
    expect(h1?.textContent).toBe('Architecture Overview')
    expect(h2?.textContent).toBe('Checklist')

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
    expect(container.querySelector('#kumi-fn-fake')).toBeNull()

    // Repeated references to [^1] get distinct DOM IDs.
    const refs = Array.from(container.querySelectorAll('a[data-footnote-ref="1"]'))
    expect(refs).toHaveLength(2)
    expect(refs[0]?.id).toBe('kumi-fnref-1')
    expect(refs[1]?.id).toBe('kumi-fnref-1-2')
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

    expect(container.querySelector('h1')?.id).toBe('phase-1-architecture')
    expect(container.querySelector('h2')?.id).toBe('phase-1-architecture-1')
    const h3s = container.querySelectorAll('h3')
    expect(h3s[0]?.id).toBe('edge-cases')
    expect(h3s[1]?.id).toBe('section')
  })
})
