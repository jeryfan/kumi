// Unit tests for zero-peer NotebookViewer and notebookViewerPlugin (text/html sanitization, SVG <img> isolation, JSON errors).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
})
