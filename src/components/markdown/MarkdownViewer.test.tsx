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
    const railTrigger = screen.getByRole('button', { name: 'Show navigation sidebar: Outline' })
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
    fireEvent.click(screen.getByRole('button', { name: 'Show Markdown source' }))
    expect(screen.getByText(/# Hello World/)).toBeTruthy()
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
})
