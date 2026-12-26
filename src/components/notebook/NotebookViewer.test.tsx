// Unit tests for zero-peer NotebookViewer and notebookViewerPlugin (sanitization, math $-patterns, memoization, resilience, a11y, controlled viewMode, labels).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer, type ViewerSource } from '../viewer/index.js'
import {
  DEFAULT_NOTEBOOK_VIEWER_LABELS,
  NotebookViewer,
  notebookViewerPlugin,
  type NotebookViewMode
} from './index.js'

function makeNotebookJson(
  cells: ReadonlyArray<Record<string, unknown>>,
  extra: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { language: 'python', display_name: 'Python 3' }
    },
    cells,
    ...extra
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NotebookViewer', () => {
  it('sanitizes text/html outputs, isolates image/svg+xml outputs via <img>, and renders code/stream/error cells', () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-nb-svg')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const notebook = makeNotebookJson([
      {
        id: 'md-1',
        cell_type: 'markdown',
        source: ['# Analysis\n', 'Equation: $x + 1$']
      },
      {
        id: 'code-1',
        cell_type: 'code',
        execution_count: 1,
        source: ['print("hello")\n', 'df.head()'],
        outputs: [
          {
            output_type: 'stream',
            name: 'stdout',
            text: ['\u001b[32mhello\u001b[0m\n']
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/html': [
                '<table><tr><th>Col</th></tr><tr><td>Val</td></tr></table>',
                '<script>window.pwn = 1</script>',
                '<img src=x onerror="alert(1)">',
                '<a href="javascript:alert(2)">Bad Link</a>'
              ]
            }
          },
          {
            output_type: 'display_data',
            data: {
              'image/svg+xml': [
                '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(3)</script><circle r="10"/></svg>'
              ]
            }
          },
          {
            output_type: 'error',
            ename: 'ValueError',
            evalue: 'bad input',
            traceback: ['\u001b[31mTraceback line 1\u001b[0m']
          }
        ]
      }
    ])

    const { container, unmount } = render(
      <NotebookViewer
        name="analysis.ipynb"
        source={{ kind: 'text', text: notebook }}
        renderMarkdown={(md) => `<h1>${md}</h1><script>bad()</script>`}
        renderMath={(expr) => `<span class="math">${expr}</span>`}
        highlightCode={(code) => `<span class="kw">${code}</span><script>evil()</script>`}
      />
    )

    // Execution prompt and cleaned ANSI stream output
    expect(screen.getByText('In [1]:')).toBeTruthy()
    expect(screen.getByText('Out[1]:')).toBeTruthy()
    expect(screen.getByText('hello')).toBeTruthy()
    expect(screen.getByText('ValueError: bad input')).toBeTruthy()
    expect(screen.getByText('Traceback line 1')).toBeTruthy()

    // text/html output keeps safe table wrapped in scrollable container while stripping scripts & unsafe links
    const htmlOutput = container.querySelector('[data-output-mime="text/html"]')
    expect(htmlOutput?.querySelector('.kumi-notebook-table-wrap > table')).not.toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.innerHTML.toLowerCase()).not.toContain('onerror')
    expect(container.innerHTML.toLowerCase()).not.toContain('javascript:')

    // image/svg+xml MUST be rendered via <img> isolation, never inline <svg> inside notebook cells
    const svgImg = container.querySelector('img[data-output-mime="image/svg+xml"]')
    expect(svgImg).not.toBeNull()
    expect(svgImg?.getAttribute('src')).toBe('blob:kumi-nb-svg')
    expect(svgImg?.getAttribute('alt')).toBe(DEFAULT_NOTEBOOK_VIEWER_LABELS.svgOutputAlt)
    expect(container.querySelector('[data-slot="notebook-viewer"] svg')).toBeNull()
    expect(createSpy).toHaveBeenCalled()

    unmount()
    expect(revokeSpy).toHaveBeenCalledWith('blob:kumi-nb-svg')
  })

  it("preserves $50, $&, $$, $`, and $' literally when replacing inline and display math placeholders (P1 regression)", () => {
    const ipynb = makeNotebookJson([
      {
        id: 'math-dollar',
        cell_type: 'markdown',
        source: ['Inline: $price$\n\n$$block_price$$']
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="currency.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={(md) =>
          md
            .split('\n\n')
            .map((part) => `<p>${part}</p>`)
            .join('')
        }
        renderMath={(expr, displayMode) =>
          displayMode
            ? `<div data-display-math>${expr}: $50 $&amp; $$ $\` $'</div>`
            : `<span data-inline-math>${expr}: $50 $&amp; $$ $\` $'</span>`
        }
      />
    )

    const inlineEl = container.querySelector('[data-inline-math]')
    const displayEl = container.querySelector('[data-display-math]')
    expect(inlineEl?.textContent).toBe("price: $50 $& $$ $` $'")
    expect(displayEl?.textContent).toBe("block_price: $50 $& $$ $` $'")
    expect(container.textContent).not.toContain('KUMIMATHTOKEN')
  })

  it('does not run renderMath inside inline backtick spans or fenced code blocks and keeps standalone registry stable', async () => {
    const renderMath = vi.fn((expr: string, display: boolean) =>
      display ? `<div data-math-block>${expr}</div>` : `<span data-math-inline>${expr}</span>`
    )
    const ipynb = makeNotebookJson([
      {
        id: 'md-code-math',
        cell_type: 'markdown',
        source: [
          'Run `$HOME` and `$USER` with prose math $x + 1$.\n\n',
          '```bash\n',
          'echo $FOO $BAR\n',
          'echo $$not_block$$\n',
          '```\n\n',
          '$$\n',
          'E = mc^2\n',
          '$$'
        ]
      }
    ])

    const loaderSpy = vi.fn(async () => ({ kind: 'text' as const, text: ipynb }))
    const source: ViewerSource = { kind: 'loader', load: loaderSpy }

    const { container, rerender } = render(
      <NotebookViewer
        name="shell-math.ipynb"
        source={source}
        renderMath={renderMath}
        renderMarkdown={(md) => md}
      />
    )

    await waitFor(() => {
      expect(loaderSpy).toHaveBeenCalledTimes(1)
      expect(renderMath).toHaveBeenCalledWith('x + 1', false)
      expect(renderMath).toHaveBeenCalledWith('E = mc^2', true)
    })

    expect(renderMath).not.toHaveBeenCalledWith(expect.stringContaining('HOME'), expect.anything())
    expect(renderMath).not.toHaveBeenCalledWith(expect.stringContaining('FOO'), expect.anything())
    expect(renderMath).not.toHaveBeenCalledWith('not_block', expect.anything())
    expect(container.textContent).toContain('`$HOME`')
    expect(container.textContent).toContain('echo $FOO $BAR')

    // Rerendering with fresh inline callbacks must NOT rebuild registry or re-invoke loader.
    rerender(
      <NotebookViewer
        name="shell-math.ipynb"
        source={source}
        renderMath={(expr) => `<span>${expr}</span>`}
        renderMarkdown={(md) => md}
        highlightCode={(c) => c}
      />
    )
    expect(loaderSpy).toHaveBeenCalledTimes(1)
  })

  it('memoizes renderMarkdown, renderMath, and highlightCode so typing in Find does not re-run renderers', () => {
    const renderMarkdown = vi.fn((md: string) => `<p>${md}</p>`)
    const renderMath = vi.fn((expr: string) => `<span class="math">${expr}</span>`)
    const highlightCode = vi.fn((code: string) => `<span class="code">${code}</span>`)

    const ipynb = makeNotebookJson([
      {
        id: 'md-memo',
        cell_type: 'markdown',
        source: 'Searchable needle with $a + b$'
      },
      {
        id: 'code-memo',
        cell_type: 'code',
        execution_count: 1,
        source: 'value = "needle"',
        outputs: [
          {
            output_type: 'display_data',
            data: { 'text/markdown': 'Output needle' }
          }
        ]
      }
    ])

    render(
      <NotebookViewer
        name="memo.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={renderMarkdown}
        renderMath={renderMath}
        highlightCode={highlightCode}
      />
    )

    // 2 markdown renders (1 markdown cell + 1 text/markdown output), 1 math render, 1 code highlight
    expect(renderMarkdown).toHaveBeenCalledTimes(2)
    expect(renderMath).toHaveBeenCalledTimes(1)
    expect(highlightCode).toHaveBeenCalledTimes(1)

    // Open Find and type incrementally + step matches
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const input = screen.getByPlaceholderText('Find...')
    fireEvent.change(input, { target: { value: 'n' } })
    fireEvent.change(input, { target: { value: 'ne' } })
    fireEvent.change(input, { target: { value: 'nee' } })
    fireEvent.change(input, { target: { value: 'needle' } })
    expect(screen.getByText('1 / 3')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(screen.getByText('1 / 3')).toBeTruthy()

    // None of the expensive render/highlight callbacks were re-invoked during Find typing/stepping
    expect(renderMarkdown).toHaveBeenCalledTimes(2)
    expect(renderMath).toHaveBeenCalledTimes(1)
    expect(highlightCode).toHaveBeenCalledTimes(1)
  })

  it('syncs Find counts across cells and outputs, strips ECMA-48 CSI/OSC sequences, protects math placeholders around renderMarkdown, and handles duplicate cell IDs', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'dup-id',
        cell_type: 'markdown',
        source: 'Formula $a_1 + b_2$ and needle here.'
      },
      {
        id: 'dup-id',
        cell_type: 'code',
        execution_count: 1,
        source: 'print("needle")',
        outputs: [
          {
            output_type: 'stream',
            name: 'stdout',
            text: '\u001b[?25l\u001b]8;;https://example.test\u0007needle link\u001b]8;;\u001b\\\u001b[0m'
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/html': '<p>HTML needle output</p>'
            }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="audit.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMath={(expr) => `<span class="katex-mock" data-expr="${expr}">${expr}</span>`}
        renderMarkdown={(md) =>
          `<p>${md.replace(/</g, '&lt;').replace(/_([^_]+)_/g, '<em>$1</em>')}</p>`
        }
      />
    )

    // Math placeholder was protected through renderMarkdown (not escaped or turned into <em>).
    const mathEl = container.querySelector('.katex-mock')
    expect(mathEl?.textContent).toBe('a_1 + b_2')

    // ECMA-48 CSI (`\x1b[?25l`) and OSC 8 hyperlinks are cleanly stripped.
    expect(container.textContent).toContain('needle link')
    expect(container.textContent).not.toContain('?25l')
    expect(container.textContent).not.toContain('https://example.test')

    // Find "needle" matches markdown (1) + code (1) + stream output (1) + text/html output (1) = 4 marks
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'needle' } })
    expect(screen.getByText('1 / 4')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByText('2 / 4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(screen.getByText('1 / 4')).toBeTruthy()
  })

  it('traps throwing renderMarkdown callbacks and degrades safely to plain escaped text', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'md-throw',
        cell_type: 'markdown',
        source: 'Plain fallback <script>alert(1)</script> text'
      },
      {
        id: 'code-md-out',
        cell_type: 'code',
        execution_count: 1,
        source: 'display_md()',
        outputs: [
          {
            output_type: 'display_data',
            data: { 'text/markdown': 'Rich md fallback <b>raw</b>' }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="md-throw.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={() => {
          throw new Error('markdown crash')
        }}
      />
    )

    expect(container.querySelector('.kumi-notebook-markdown-plain')?.textContent).toBe(
      'Plain fallback <script>alert(1)</script> text'
    )
    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByText('Rich md fallback <b>raw</b>')).toBeTruthy()
  })

  it('traps throwing renderMath callbacks per expression and escapes raw math safely without breaking sibling math', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'math-throw',
        cell_type: 'markdown',
        source: 'Good: $x^2$ and Bad: $<img src=x onerror=alert(1)>$'
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="math-throw.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={(md) => `<p>${md}</p>`}
        renderMath={(expr) => {
          if (expr.includes('onerror')) {
            throw new Error('KaTeX parse error')
          }
          return `<span data-ok-math>${expr}</span>`
        }}
      />
    )

    expect(container.querySelector('[data-ok-math]')?.textContent).toBe('x^2')
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('$<img src=x onerror=alert(1)>$')
  })

  it('traps throwing highlightCode callbacks and falls back to safe plain code', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'code-throw',
        cell_type: 'code',
        execution_count: 3,
        source: 'const x = "<script>boom()</script>"'
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="hl-throw.ipynb"
        source={{ kind: 'text', text: ipynb }}
        highlightCode={() => {
          throw new Error('highlighter failed')
        }}
      />
    )

    expect(screen.getByText('const x = "<script>boom()</script>"')).toBeTruthy()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('code[data-kumi-raw-html]')).toBeNull()
  })

  it('renders Python error tracebacks with non-assertive role="region" instead of role="alert"', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'err-cell',
        cell_type: 'code',
        execution_count: 2,
        source: '1 / 0',
        outputs: [
          {
            output_type: 'error',
            ename: 'ZeroDivisionError',
            evalue: 'division by zero',
            traceback: ['Traceback (most recent call last):', 'ZeroDivisionError: division by zero']
          }
        ]
      }
    ])

    render(<NotebookViewer name="err.ipynb" source={{ kind: 'text', text: ipynb }} />)

    expect(screen.queryByRole('alert')).toBeNull()
    const errorRegion = screen.getByRole('region', {
      name: DEFAULT_NOTEBOOK_VIEWER_LABELS.errorOutput
    })
    expect(errorRegion.getAttribute('data-output-type')).toBe('error')
    expect(errorRegion.textContent).toContain('ZeroDivisionError: division by zero')
  })

  it('wraps HTML tables in markdown and rich text/html outputs inside .kumi-notebook-table-wrap without display:block in notebook.css', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'md-table',
        cell_type: 'markdown',
        source: '| A | B |\n|---|---|\n| 1 | 2 |'
      },
      {
        id: 'html-table',
        cell_type: 'code',
        execution_count: 1,
        source: 'df',
        outputs: [
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/html':
                '<table class="dataframe"><thead><tr><th>K</th></tr></thead><tbody><tr><td><table><tr><td>Nested</td></tr></table></td></tr></tbody></table>'
            }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="tables.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={() => '<table><thead><tr><th>A</th><th>B</th></tr></thead></table>'}
      />
    )

    const mdWrap = container.querySelector('.kumi-notebook-markdown .kumi-notebook-table-wrap')
    expect(mdWrap).not.toBeNull()
    expect(mdWrap?.querySelector('table')).not.toBeNull()

    const htmlWraps = container.querySelectorAll(
      '[data-output-mime="text/html"] .kumi-notebook-table-wrap'
    )
    // Outer table gets a single wrapper (nested table inside <td> does not double-wrap).
    expect(htmlWraps).toHaveLength(1)
    expect(htmlWraps[0]?.querySelector('table.dataframe')).not.toBeNull()

    // Verify notebook.css preserves native table semantics (no display: block on table),
    // includes :focus-visible on links, reduced-motion media query, and clean dark/light custom props.
    const cssText = readFileSync(
      resolvePath(process.cwd(), 'src/components/notebook/notebook.css'),
      'utf8'
    )
    expect(cssText).toContain('.kumi-notebook-table-wrap')
    expect(cssText).not.toMatch(/\.kumi-notebook-markdown\s+table\s*\{[^}]*display\s*:\s*block/)
    expect(cssText).not.toMatch(/\.kumi-notebook-output-html\s+table\s*\{[^}]*display\s*:\s*block/)
    expect(cssText).toContain(':focus-visible')
    expect(cssText).toContain('@media (prefers-reduced-motion: reduce)')
    expect(cssText).toContain('--_kumi-notebook-img-bg')
  })

  it('sets data-kumi-scope="" on root when styled and strips all .kumi-* classes and data-kumi-scope when unstyled={true}', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'md-u',
        cell_type: 'markdown',
        source: 'Hello table'
      },
      {
        id: 'code-u',
        cell_type: 'code',
        execution_count: 1,
        source: 'print("findme")',
        outputs: [
          {
            output_type: 'stream',
            name: 'stderr',
            text: 'warn findme'
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: { 'text/html': '<table><tr><td>findme</td></tr></table>' }
          }
        ]
      }
    ])

    const styled = render(
      <NotebookViewer
        name="styled.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={() => '<table><tr><td>md</td></tr></table>'}
      />
    )
    const styledRoot = styled.container.querySelector('[data-slot="root"]')
    expect(styledRoot?.getAttribute('data-kumi-scope')).toBe('')
    expect(styled.container.querySelector('.kumi-notebook-viewer')).not.toBeNull()
    styled.unmount()

    const headless = render(
      <NotebookViewer
        name="unstyled.ipynb"
        source={{ kind: 'text', text: ipynb }}
        unstyled
        renderMarkdown={() => '<table><tr><td>md</td></tr></table>'}
      />
    )
    const root = headless.container.querySelector('[data-slot="root"]')
    expect(root?.hasAttribute('data-kumi-scope')).toBe(false)

    // Activate Find so mark[data-kumi-find] is also mounted and verified class-free
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'findme' } })
    expect(headless.container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(3)

    // Semantic structure preserved
    expect(headless.container.querySelector('[data-slot="notebook-viewer"]')).not.toBeNull()
    expect(headless.container.querySelector('[data-slot="notebook-table-wrap"]')).not.toBeNull()
    expect(headless.container.querySelectorAll('table')).toHaveLength(2)

    // Zero .kumi-* classes anywhere in the DOM
    const allElements = headless.container.querySelectorAll('*')
    for (const el of allElements) {
      const cls = el.getAttribute('class') ?? ''
      expect(cls).not.toMatch(/\bkumi-/)
    }
  })

  it('applies classNames slot overrides and forwards ref to root element', () => {
    const ref = createRef<HTMLDivElement>()
    const ipynb = makeNotebookJson([{ id: 'raw-1', cell_type: 'raw', source: 'raw line' }])

    const { container } = render(
      <NotebookViewer
        ref={ref}
        name="slots.ipynb"
        source={{ kind: 'text', text: ipynb }}
        className="custom-outer"
        classNames={{
          root: 'slot-root',
          toolbar: 'slot-toolbar',
          stage: 'slot-stage',
          findBar: 'slot-findbar'
        }}
      />
    )

    expect(ref.current).toBeInstanceOf(HTMLDivElement)
    expect(ref.current?.getAttribute('data-slot')).toBe('root')
    expect(ref.current?.classList.contains('custom-outer')).toBe(true)
    expect(ref.current?.classList.contains('slot-root')).toBe(true)
    expect(
      container.querySelector('[data-slot="toolbar"]')?.classList.contains('slot-toolbar')
    ).toBe(true)
    expect(container.querySelector('[data-slot="stage"]')?.classList.contains('slot-stage')).toBe(
      true
    )

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    expect(
      container.querySelector('[data-slot="findBar"]')?.classList.contains('slot-findbar')
    ).toBe(true)
  })

  it('renders image/png and image/jpeg base64 data URIs with whitespace stripped and isolates image/svg+xml in <img>', () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:svg-isolated')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const ipynb = makeNotebookJson([
      {
        id: 'img-cell',
        cell_type: 'code',
        execution_count: 1,
        source: 'plot()',
        outputs: [
          {
            output_type: 'display_data',
            data: { 'image/png': ['iVBORw0K\n', '  GgoAAA=='] }
          },
          {
            output_type: 'display_data',
            data: { 'image/jpeg': '/9j/4AAQ\nSkZJRg==' }
          },
          {
            output_type: 'display_data',
            data: {
              'image/svg+xml':
                '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'
            }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer name="images.ipynb" source={{ kind: 'text', text: ipynb }} />
    )

    const pngImg = screen.getByAltText('Notebook image/png output')
    expect(pngImg.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgoAAA==')

    const jpegImg = screen.getByAltText('Notebook image/jpeg output')
    expect(jpegImg.getAttribute('src')).toBe('data:image/jpeg;base64,/9j/4AAQSkZJRg==')

    const svgImg = screen.getByAltText('Notebook SVG output')
    expect(svgImg.getAttribute('src')).toBe('blob:svg-isolated')
    expect(container.querySelector('[data-slot="notebook-viewer"] svg')).toBeNull()
    expect(createSpy).toHaveBeenCalledTimes(1)
  })

  it('reports explicit errors on malformed JSON, non-object roots, malformed nbformat, and non-array cells', () => {
    const { rerender } = render(
      <NotebookViewer name="broken.ipynb" source={{ kind: 'text', text: '{ not valid json' }} />
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/Invalid Jupyter notebook JSON/)).toBeTruthy()

    rerender(<NotebookViewer name="array.ipynb" source={{ kind: 'text', text: '[1, 2, 3]' }} />)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/root value must be a JSON object/)).toBeTruthy()

    rerender(
      <NotebookViewer
        name="bad-nbformat.ipynb"
        source={{ kind: 'text', text: JSON.stringify({ nbformat: '4', cells: [] }) }}
      />
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/"nbformat" must be a positive integer/)).toBeTruthy()

    rerender(
      <NotebookViewer
        name="zero-nbformat.ipynb"
        source={{ kind: 'text', text: JSON.stringify({ nbformat: 0, cells: [] }) }}
      />
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/"nbformat" must be a positive integer/)).toBeTruthy()

    rerender(
      <NotebookViewer
        name="bad-cells.ipynb"
        source={{ kind: 'text', text: JSON.stringify({ nbformat: 4, cells: 'not-an-array' }) }}
      />
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/missing "cells" array/)).toBeTruthy()
  })

  it('cancels stale loads via AbortSignal on rapid source switches so late responses never overwrite newer notebooks', async () => {
    let resolveSlow!: (value: { readonly kind: 'text'; readonly text: string }) => void
    let slowSignal: AbortSignal | undefined

    const slowSource: ViewerSource = {
      kind: 'loader',
      load: (signal) => {
        slowSignal = signal
        return new Promise((resolve) => {
          resolveSlow = resolve
        })
      }
    }

    const fastNotebook = makeNotebookJson([
      { id: 'fast', cell_type: 'raw', source: 'FRESH CONTENT' }
    ])
    const staleNotebook = makeNotebookJson([
      { id: 'stale', cell_type: 'raw', source: 'STALE CONTENT' }
    ])

    const fastSource: ViewerSource = {
      kind: 'loader',
      load: async () => ({ kind: 'text', text: fastNotebook })
    }

    const { rerender } = render(<NotebookViewer name="a.ipynb" source={slowSource} />)
    expect(slowSignal?.aborted).toBe(false)

    // Switch rapidly before slowSource settles
    rerender(<NotebookViewer name="b.ipynb" source={fastSource} />)
    expect(slowSignal?.aborted).toBe(true)

    await waitFor(() => {
      expect(screen.getByText('FRESH CONTENT')).toBeTruthy()
    })

    // Resolve slowSource late — must NOT overwrite FRESH CONTENT
    resolveSlow({ kind: 'text', text: staleNotebook })
    await Promise.resolve()

    expect(screen.getByText('FRESH CONTENT')).toBeTruthy()
    expect(screen.queryByText('STALE CONTENT')).toBeNull()
  })

  it('supports controlled viewMode + onViewModeChange alongside uncontrolled defaultViewMode', () => {
    const ipynb = makeNotebookJson([{ id: 'c1', cell_type: 'raw', source: 'Cell Body' }])
    const onViewModeChange = vi.fn<(mode: NotebookViewMode) => void>()

    const { rerender } = render(
      <NotebookViewer
        name="controlled.ipynb"
        source={{ kind: 'text', text: ipynb }}
        viewMode="rendered"
        onViewModeChange={onViewModeChange}
      />
    )

    expect(screen.getByText('Cell Body')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show notebook JSON' }))
    expect(onViewModeChange).toHaveBeenCalledWith('source')
    // Controlled prop did not change yet, so rendered view stays mounted
    expect(screen.getByText('Cell Body')).toBeTruthy()

    // Parent updates viewMode -> switches to raw JSON source
    rerender(
      <NotebookViewer
        name="controlled.ipynb"
        source={{ kind: 'text', text: ipynb }}
        viewMode="source"
        onViewModeChange={onViewModeChange}
      />
    )
    expect(screen.getByText(/"nbformat":4/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show rendered notebook' }))
    expect(onViewModeChange).toHaveBeenCalledWith('rendered')

    // Uncontrolled with defaultViewMode="source"
    cleanup()
    const uncontrolledSpy = vi.fn()
    render(
      <NotebookViewer
        name="uncontrolled.ipynb"
        source={{ kind: 'text', text: ipynb }}
        defaultViewMode="source"
        onViewModeChange={uncontrolledSpy}
      />
    )
    expect(screen.getByText(/"nbformat":4/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show rendered notebook' }))
    expect(uncontrolledSpy).toHaveBeenCalledWith('rendered')
    expect(screen.getByText('Cell Body')).toBeTruthy()
  })

  it('supports custom labels overrides for all NotebookViewer and FileViewer strings', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:custom-svg')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const ipynb = makeNotebookJson([
      {
        id: 'code-lbl',
        cell_type: 'code',
        execution_count: 7,
        source: 'x = 1',
        outputs: [
          {
            output_type: 'execute_result',
            execution_count: 7,
            data: { 'image/png': 'iVBORw0KGgo=' }
          },
          {
            output_type: 'display_data',
            data: { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg"/>' }
          },
          {
            output_type: 'error',
            ename: 'RuntimeError',
            evalue: 'boom',
            traceback: ['line 1']
          }
        ]
      }
    ])

    const customLabels = {
      toolbar: 'Custom notebook bar',
      find: 'Search notebook',
      showSource: 'View raw JSON',
      showRendered: 'View cells',
      errorOutput: 'Python exception',
      emptyNotebook: 'No cells yet',
      svgOutputAlt: 'Vector chart',
      imageOutputAlt: (mime: string) => `Chart (${mime})`,
      inputPrompt: (count: number | null) => (count !== null ? `Exec #${count}` : 'Exec #?'),
      outputPrompt: (count: number) => `Result #${count}`
    }

    const { rerender } = render(
      <NotebookViewer
        name="labels.ipynb"
        source={{ kind: 'text', text: ipynb }}
        labels={customLabels}
      />
    )

    expect(screen.getByRole('toolbar', { name: 'Custom notebook bar' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Search notebook' })).toBeTruthy()
    expect(screen.getByText('Exec #7')).toBeTruthy()
    expect(screen.getByText('Result #7')).toBeTruthy()
    expect(screen.getByAltText('Chart (image/png)')).toBeTruthy()
    expect(screen.getByAltText('Vector chart')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Python exception' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'View raw JSON' }))
    expect(screen.getByRole('button', { name: 'View cells' })).toBeTruthy()

    // Empty notebook uses custom emptyNotebook label
    rerender(
      <NotebookViewer
        name="empty.ipynb"
        source={{ kind: 'text', text: makeNotebookJson([]) }}
        viewMode="rendered"
        labels={customLabels}
      />
    )
    expect(screen.getByText('No cells yet')).toBeTruthy()
  })

  it('renders an explicit empty state for notebooks with zero cells', () => {
    const { container } = render(
      <NotebookViewer name="empty.ipynb" source={{ kind: 'text', text: makeNotebookJson([]) }} />
    )

    const emptyEl = container.querySelector('[data-slot="notebook-empty"]')
    expect(emptyEl).not.toBeNull()
    expect(emptyEl?.textContent).toBe(DEFAULT_NOTEBOOK_VIEWER_LABELS.emptyNotebook)
  })

  it('renders raw cells, null execution counts, stderr streams, application/json, text/markdown, and text/plain outputs', () => {
    const ipynb = makeNotebookJson([
      { id: 'raw-1', cell_type: 'raw', source: 'Raw LaTeX block' },
      {
        id: 'code-2',
        cell_type: 'code',
        execution_count: null,
        source: 'run()',
        outputs: [
          {
            output_type: 'stream',
            name: 'stderr',
            text: '\u001b[33mWarning: deprecated\u001b[0m'
          },
          {
            output_type: 'display_data',
            data: { 'application/json': { status: 'ok', count: 42 } }
          },
          {
            output_type: 'display_data',
            data: { 'text/markdown': '**bold md**' }
          },
          {
            output_type: 'display_data',
            data: { 'text/plain': '\u001b[36mplain value\u001b[0m' }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer name="rich.ipynb" source={{ kind: 'text', text: ipynb }} />
    )

    expect(screen.getByText('Raw LaTeX block')).toBeTruthy()
    expect(screen.getByText('In [ ]:')).toBeTruthy()
    const stderrEl = container.querySelector('[data-stream-name="stderr"]')
    expect(stderrEl?.classList.contains('kumi-notebook-output-stderr')).toBe(true)
    expect(stderrEl?.textContent).toBe('Warning: deprecated')
    expect(container.textContent).toContain('"status": "ok"')
    expect(container.textContent).toContain('"count": 42')
    expect(screen.getByText('**bold md**')).toBeTruthy()
    expect(screen.getByText('plain value')).toBeTruthy()
  })

  it('strips XSS payloads across text/html, text/markdown, renderMarkdown, renderMath, and highlightCode while preserving safe links', () => {
    const ipynb = makeNotebookJson([
      {
        id: 'xss-md',
        cell_type: 'markdown',
        source: 'Math $x$ and link'
      },
      {
        id: 'xss-code',
        cell_type: 'code',
        execution_count: 1,
        source: 'x = 1',
        outputs: [
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/html':
                '<a href="https://example.com" target="_blank">Safe</a>' +
                '<a href="vbscript:msgbox(1)">Bad1</a>' +
                '<a href="data:text/html,<script>alert(1)</script>">Bad2</a>' +
                '<iframe srcdoc="<script>alert(2)</script>"></iframe>' +
                '<div onclick="alert(3)" style="background:url(javascript:alert(4))">Content</div>'
            }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer
        name="xss.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMarkdown={(md) => `${md}<iframe src="https://evil.test"></iframe>`}
        renderMath={() => '<span onmouseover="alert(5)">x</span><script>evil()</script>'}
        highlightCode={(code) => `<span onload="alert(6)">${code}</span>`}
      />
    )

    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    const html = container.innerHTML.toLowerCase()
    expect(html).not.toContain('vbscript:')
    expect(html).not.toContain('data:text/html')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('onmouseover')
    expect(html).not.toContain('onload')

    const safeLink = screen.getByRole('link', { name: 'Safe' })
    expect(safeLink.getAttribute('href')).toBe('https://example.com')
    expect(safeLink.getAttribute('rel')).toContain('noopener')
  })

  it('works via notebookViewerPlugin() inside FileViewer, supports source toggle and toolbar download action', () => {
    const onDownload = vi.fn()
    const onViewModeChange = vi.fn()
    const registry = createViewerRegistry().use(
      notebookViewerPlugin({
        onViewModeChange,
        labels: { showSource: 'Inspect JSON', showRendered: 'Back to notebook' }
      })
    )
    const ipynb = makeNotebookJson([{ cell_type: 'raw', source: 'Raw notebook content' }])

    render(
      <FileViewer
        registry={registry}
        onDownload={onDownload}
        resource={{
          name: 'demo.ipynb',
          source: { kind: 'text', text: ipynb }
        }}
      />
    )

    expect(screen.getByText('Raw notebook content')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Inspect JSON' }))
    expect(onViewModeChange).toHaveBeenCalledWith('source')
    expect(screen.getByText(/"nbformat":4/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Back to notebook' }))
    expect(onViewModeChange).toHaveBeenCalledWith('rendered')
    expect(screen.getByText('Raw notebook content')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(onDownload).toHaveBeenCalledTimes(1)
  })

  it('loads async Blob sources via readSourceAsText and surfaces read errors cleanly', async () => {
    const ipynb = makeNotebookJson([{ id: 'blob-1', cell_type: 'raw', source: 'From Blob' }])
    const blob = new Blob([ipynb], { type: 'application/x-ipynb+json' })

    const { rerender } = render(
      <NotebookViewer name="blob.ipynb" source={{ kind: 'blob', blob }} />
    )

    await waitFor(() => {
      expect(screen.getByText('From Blob')).toBeTruthy()
    })

    const failingSource: ViewerSource = {
      kind: 'loader',
      load: async () => {
        throw new Error('Network offline')
      }
    }
    rerender(<NotebookViewer name="offline.ipynb" source={failingSource} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(screen.getByText(/Network offline/)).toBeTruthy()
    })
  })

  it('supports case-sensitive Find matching and Find highlighting inside JSON source mode', () => {
    const ipynb = makeNotebookJson([
      { id: 'case-1', cell_type: 'raw', source: 'Alpha alpha ALPHA' }
    ])

    const { container } = render(
      <NotebookViewer name="case.ipynb" source={{ kind: 'text', text: ipynb }} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'Alpha' } })
    expect(screen.getByText('1 / 3')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    expect(screen.getByText('1 / 1')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(1)

    // Switch to raw JSON source mode and verify Find marks sync in source mode too
    fireEvent.click(screen.getByRole('button', { name: 'Show notebook JSON' }))
    expect(container.querySelector('[data-slot="notebook-source"]')).not.toBeNull()
    expect(screen.getByText('1 / 1')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(1)
  })

  it('aborts in-flight Stage 2 URL fetch via AbortSignal when switching url sources rapidly', async () => {
    const signals: AbortSignal[] = []
    let resolveFirstFetch!: (res: Response) => void

    const firstNb = makeNotebookJson([{ id: 'u1', cell_type: 'raw', source: 'STALE URL NOTEBOOK' }])
    const secondNb = makeNotebookJson([
      { id: 'u2', cell_type: 'raw', source: 'FRESH URL NOTEBOOK' }
    ])

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.signal) {
        signals.push(init.signal)
      }
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('first.ipynb')) {
        return new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve
        })
      }
      return Promise.resolve(new Response(secondNb, { status: 200 }))
    })

    const { rerender } = render(
      <NotebookViewer
        name="first.ipynb"
        source={{ kind: 'url', url: 'https://example.test/first.ipynb' }}
      />
    )

    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(false)

    rerender(
      <NotebookViewer
        name="second.ipynb"
        source={{ kind: 'url', url: 'https://example.test/second.ipynb' }}
      />
    )

    expect(signals[0]?.aborted).toBe(true)

    await waitFor(() => {
      expect(screen.getByText('FRESH URL NOTEBOOK')).toBeTruthy()
    })

    resolveFirstFetch(new Response(firstNb, { status: 200 }))
    await Promise.resolve()

    expect(screen.getByText('FRESH URL NOTEBOOK')).toBeTruthy()
    expect(screen.queryByText('STALE URL NOTEBOOK')).toBeNull()
  })

  it('sanitizes image/svg+xml outputs before creating Blob URLs and skips invalid SVG payloads (P0-1)', async () => {
    const createdBlobs: Blob[] = []
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      if (obj instanceof Blob) {
        createdBlobs.push(obj)
      }
      return `blob:kumi-nb-sanitized-${createdBlobs.length}`
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const maliciousSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">',
      '<script>alert(2)</script>',
      '<foreignObject width="100" height="50"><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(3)"/></div></foreignObject>',
      '<image href="https://evil.example/track.png" xlink:href="https://evil.example/track2.png" width="10" height="10"/>',
      '<use href="https://evil.example/sprite.svg#a" xlink:href="https://evil.example/sprite.svg#b"/>',
      '<a href="javascript:alert(4)"><circle cx="10" cy="10" r="8" onclick="alert(5)"/></a>',
      '</svg>'
    ].join('')

    const ipynb = makeNotebookJson([
      {
        id: 'svg-xss',
        cell_type: 'code',
        execution_count: 1,
        source: 'render_svg()',
        outputs: [
          {
            output_type: 'display_data',
            data: { 'image/svg+xml': [maliciousSvg] }
          },
          {
            output_type: 'display_data',
            data: {
              'image/svg+xml': [
                '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>'
              ]
            }
          }
        ]
      }
    ])

    const { container } = render(
      <NotebookViewer name="svg-security.ipynb" source={{ kind: 'text', text: ipynb }} />
    )

    // Only the valid (sanitized) SVG creates a Blob URL; the DOCTYPE XXE payload is skipped safely.
    expect(createSpy).toHaveBeenCalledTimes(1)
    const imgs = container.querySelectorAll('img[data-output-mime="image/svg+xml"]')
    expect(imgs).toHaveLength(1)

    const sanitizedBlob = createdBlobs[0]
    expect(sanitizedBlob?.type).toBe('image/svg+xml')
    const sanitizedText = sanitizedBlob
      ? new TextDecoder().decode(await sanitizedBlob.arrayBuffer())
      : ''
    expect(sanitizedText.toLowerCase()).not.toContain('<script')
    expect(sanitizedText.toLowerCase()).not.toContain('onload')
    expect(sanitizedText.toLowerCase()).not.toContain('onclick')
    expect(sanitizedText.toLowerCase()).not.toContain('<foreignobject')
    expect(sanitizedText.toLowerCase()).not.toContain('evil.example')
    expect(sanitizedText.toLowerCase()).not.toContain('javascript:')
    expect(sanitizedText).toContain('<circle')
  })

  it('stabilizes inline url source props so parent re-renders do not re-fetch the notebook', async () => {
    const ipynb = makeNotebookJson([
      { id: 'c1', cell_type: 'markdown', source: 'Inline URL Notebook' }
    ])
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(ipynb, { status: 200 }))

    const { rerender } = render(
      <NotebookViewer
        source={{ kind: 'url', url: 'https://example.test/analysis.ipynb' }}
        name="analysis.ipynb"
      />
    )

    await waitFor(() => {
      expect(screen.getByText('Inline URL Notebook')).toBeTruthy()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    rerender(
      <NotebookViewer
        source={{ kind: 'url', url: 'https://example.test/analysis.ipynb' }}
        name="analysis.ipynb"
      />
    )
    await Promise.resolve()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})
