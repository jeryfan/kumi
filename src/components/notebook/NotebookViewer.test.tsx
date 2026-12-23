// Unit tests for zero-peer NotebookViewer and notebookViewerPlugin (text/html sanitization, SVG <img> isolation, JSON errors).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { NotebookViewer, notebookViewerPlugin } from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NotebookViewer', () => {
  it('sanitizes text/html outputs, isolates image/svg+xml outputs via <img>, and renders code/stream/error cells', () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kumi-nb-svg')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const notebook = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: { language: 'python', display_name: 'Python 3' }
      },
      cells: [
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
      ]
    }

    const { container, unmount } = render(
      <NotebookViewer
        name="analysis.ipynb"
        source={{ kind: 'text', text: JSON.stringify(notebook) }}
        renderMarkdown={(md) => `<h1>${md}</h1><script>bad()</script>`}
        renderMath={(expr) => `<span class="math">${expr}</span>`}
        highlightCode={(code) => `<span class="kw">${code}</span><script>evil()</script>`}
      />
    )

    // Execution prompt and cleaned ANSI stream output
    expect(screen.getByText('In [1]:')).toBeTruthy()
    expect(screen.getByText('hello')).toBeTruthy()
    expect(screen.getByText('ValueError: bad input')).toBeTruthy()
    expect(screen.getByText('Traceback line 1')).toBeTruthy()

    // text/html output keeps safe table while stripping <script>, onerror, and javascript: links
    const htmlOutput = container.querySelector('[data-output-mime="text/html"]')
    expect(htmlOutput?.querySelector('table')).not.toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.innerHTML.toLowerCase()).not.toContain('onerror')
    expect(container.innerHTML.toLowerCase()).not.toContain('javascript:')

    // image/svg+xml MUST be rendered via <img> isolation, never inline <svg> inside notebook cells
    const svgImg = container.querySelector('img[data-output-mime="image/svg+xml"]')
    expect(svgImg).not.toBeNull()
    expect(svgImg?.getAttribute('src')).toBe('blob:kumi-nb-svg')
    expect(container.querySelector('[data-slot="notebook-viewer"] svg')).toBeNull()
    expect(createSpy).toHaveBeenCalled()

    unmount()
    expect(revokeSpy).toHaveBeenCalledWith('blob:kumi-nb-svg')
  })

  it('reports an explicit error view on invalid .ipynb JSON', () => {
    render(
      <NotebookViewer name="broken.ipynb" source={{ kind: 'text', text: '{ not valid json' }} />
    )

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText(/Invalid Jupyter notebook JSON/)).toBeTruthy()
  })

  it('works via notebookViewerPlugin() inside FileViewer and toggles JSON source view', () => {
    const registry = createViewerRegistry().use(notebookViewerPlugin())
    const ipynb = JSON.stringify({
      nbformat: 4,
      cells: [{ cell_type: 'raw', source: 'Raw notebook content' }]
    })

    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'demo.ipynb',
          source: { kind: 'text', text: ipynb }
        }}
      />
    )

    expect(screen.getByText('Raw notebook content')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show notebook JSON' }))
    expect(screen.getByText(/"nbformat":4/)).toBeTruthy()
  })

  it('does not run renderMath inside inline backtick spans or fenced code blocks and keeps standalone registry stable (P1-7 & P1-2)', async () => {
    const renderMath = vi.fn((expr: string, display: boolean) =>
      display ? `<div data-math-block>${expr}</div>` : `<span data-math-inline>${expr}</span>`
    )
    const ipynb = JSON.stringify({
      nbformat: 4,
      cells: [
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
      ]
    })

    const loaderSpy = vi.fn(async () => ({ kind: 'text' as const, text: ipynb }))
    const source = { kind: 'loader' as const, load: loaderSpy }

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

  it('syncs Find counts across cells and outputs, strips ECMA-48 CSI/OSC sequences, protects math placeholders around renderMarkdown, and handles duplicate cell IDs', () => {
    const ipynb = JSON.stringify({
      nbformat: 4,
      cells: [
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
      ]
    })

    const { container } = render(
      <NotebookViewer
        name="audit.ipynb"
        source={{ kind: 'text', text: ipynb }}
        renderMath={(expr) => `<span class="katex-mock" data-expr="${expr}">${expr}</span>`}
        renderMarkdown={(md) =>
          // Simulate a Markdown renderer that transforms `_x_` and escapes raw angle brackets.
          `<p>${md.replace(/</g, '&lt;').replace(/_([^_]+)_/g, '<em>$1</em>')}</p>`
        }
      />
    )

    // Math placeholder was protected through renderMarkdown (not escaped or turned into <em>).
    const mathEl = container.querySelector('.katex-mock')
    expect(mathEl?.textContent).toBe('a_1 + b_2')

    // ECMA-48 CSI (`\x1b[?25l`) and OSC 8 hyperlinks (`\x1b]8;;...\x07`, `\x1b]8;;\x1b\\`) are cleanly stripped.
    expect(container.textContent).toContain('needle link')
    expect(container.textContent).not.toContain('?25l')
    expect(container.textContent).not.toContain('https://example.test')

    // Find "needle" matches markdown (1) + code (1) + stream output (1) + text/html output (1) = 4 marks, synced!
    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    fireEvent.change(screen.getByPlaceholderText('Find...'), { target: { value: 'needle' } })
    expect(screen.getByText('1 / 4')).toBeTruthy()
    expect(container.querySelectorAll('mark[data-kumi-find]')).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByText('2 / 4')).toBeTruthy()
  })
})
