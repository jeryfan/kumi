// Unit and interaction tests for @jeryfan/kumi/code-editor (CodeEditor and FindReplaceBar).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { findCodeMatches, replaceAllCodeMatches } from './FindReplaceBar.js'
import { CodeEditor, type CodeEditorDiagnostic, type CodeEditorHandle } from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function getEditorTextarea(): HTMLTextAreaElement {
  return screen.getByRole('textbox') as HTMLTextAreaElement // Why: Testing Library returns HTMLElement; CodeEditor renders a native textarea textbox.
}

function ControlledHarness() {
  const [code, setCode] = useState('line 1\nline 2\nline 3')
  return <CodeEditor value={code} onValueChange={setCode} language="plain" />
}

describe('CodeEditor rendering, scope, and provider contracts', () => {
  it('renders standalone with data-kumi-scope, forwarded ref, toolbar, gutter, highlight mirror, and status bar', () => {
    const ref = createRef<HTMLDivElement>()
    render(
      <CodeEditor
        ref={ref}
        defaultValue={'const count = 42\nexport { count }'}
        language="typescript"
        data-testid="editor-root"
      />
    )

    const root = screen.getByTestId('editor-root')
    expect(ref.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.getAttribute('data-language')).toBe('typescript')
    expect(screen.getByRole('toolbar', { name: 'Code editor actions' })).toBeTruthy()
    expect(screen.getByText('Ln 1, Col 1')).toBeTruthy()
    expect(screen.getByText('Spaces: 2')).toBeTruthy()
    expect(root.querySelectorAll('.kumi-code-gutter-row')).toHaveLength(2)
    expect(root.querySelector('.kumi-code-tok-keyword')?.textContent).toBe('const')
    expect(root.querySelector('.kumi-code-tok-number')?.textContent).toBe('42')
  })

  it('respects KumiProvider density/dir, unstyled mode, slot classNames, and label overrides', () => {
    const { rerender } = render(
      <KumiProvider density="compact" dir="rtl">
        <CodeEditor
          defaultValue="hello"
          unstyled
          classNames={{
            root: 'custom-root',
            toolbar: 'custom-toolbar',
            textarea: 'custom-textarea',
            statusBar: 'custom-status'
          }}
          labels={{
            editorRegionLabel: 'Editor de codigo',
            copyCode: 'Copiar',
            spaces: (n) => `Espacios: ${n}`
          }}
        />
      </KumiProvider>
    )

    const region = screen.getByRole('region', { name: 'Editor de codigo' })
    expect(region.hasAttribute('data-kumi-scope')).toBe(false)
    expect(region.hasAttribute('data-kumi-density')).toBe(false)
    expect(region.getAttribute('dir')).toBe('rtl')
    expect(region.className).toBe('custom-root')
    expect(region.querySelector('[data-slot="toolbar"]')?.className).toBe('custom-toolbar')
    expect(region.querySelector('[data-slot="textarea"]')?.className).toBe('custom-textarea')
    expect(region.querySelector('[data-slot="status-bar"]')?.className).toBe('custom-status')
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeTruthy()
    expect(screen.getByText('Espacios: 2')).toBeTruthy()

    rerender(
      <KumiProvider density="compact" dir="rtl">
        <CodeEditor defaultValue="hello" data-testid="styled-compact" />
      </KumiProvider>
    )
    const styled = screen.getByTestId('styled-compact')
    expect(styled.hasAttribute('data-kumi-scope')).toBe(true)
    expect(styled.getAttribute('data-kumi-density')).toBe('compact')
  })

  it('supports optional toolbar, statusBar, lineNumbers, minHeight/maxHeight, and custom toolbar slots', () => {
    const { rerender } = render(
      <CodeEditor
        defaultValue="x"
        toolbar={false}
        statusBar={false}
        lineNumbers={false}
        minHeight={180}
        maxHeight="420px"
        placeholder="Write code…"
        textareaId="custom-code-id"
      />
    )

    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(screen.queryByText('Ln 1, Col 1')).toBeNull()
    expect(document.querySelector('[data-slot="gutter"]')).toBeNull()
    const body = document.querySelector('[data-slot="body"]') as HTMLElement // Why: DOM querySelector returns Element; checking inline style requires HTMLElement.
    expect(body.style.minHeight).toBe('180px')
    expect(body.style.maxHeight).toBe('420px')
    expect(getEditorTextarea().id).toBe('custom-code-id')
    expect(getEditorTextarea().placeholder).toBe('Write code…')

    rerender(
      <CodeEditor
        defaultValue="x"
        toolbarStart={<span data-testid="start-slot">app.ts</span>}
        toolbarEnd={<button type="button">Run</button>}
      />
    )
    expect(screen.getByTestId('start-slot').textContent).toBe('app.ts')
    expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy()
  })

  it('supports controlled mode and synchronizes textarea scroll to highlight mirror and gutter', () => {
    render(<ControlledHarness />)
    const textarea = getEditorTextarea()
    fireEvent.change(textarea, { target: { value: 'updated\nline 2' } })
    expect(textarea.value).toBe('updated\nline 2')

    const highlight = document.querySelector('[data-slot="highlight"]') as HTMLElement // Why: checking scrollTop/scrollLeft on mirror element.
    const gutter = document.querySelector('[data-slot="gutter"]') as HTMLElement // Why: checking scrollTop on gutter element.
    textarea.scrollTop = 120
    textarea.scrollLeft = 48
    fireEvent.scroll(textarea)

    expect(highlight.scrollTop).toBe(120)
    expect(highlight.scrollLeft).toBe(48)
    expect(gutter.scrollTop).toBe(120)
  })
})

describe('CodeEditor keyboard ergonomics', () => {
  it('indents and outdents single and multi-line selections respecting tabSize', () => {
    const onValueChange = vi.fn()
    render(
      <CodeEditor defaultValue={'alpha\nbeta\ngamma'} tabSize={4} onValueChange={onValueChange} />
    )
    const textarea = getEditorTextarea()

    // Single caret Tab
    textarea.setSelectionRange(0, 0)
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(textarea.value).toBe('    alpha\nbeta\ngamma')
    expect(textarea.selectionStart).toBe(4)

    // Single caret Shift+Tab
    fireEvent.keyDown(textarea, { key: 'Tab', shiftKey: true })
    expect(textarea.value).toBe('alpha\nbeta\ngamma')
    expect(textarea.selectionStart).toBe(0)

    // Multi-line selection Tab
    textarea.setSelectionRange(0, 10)
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(textarea.value).toBe('    alpha\n    beta\ngamma')

    // Multi-line selection Shift+Tab
    fireEvent.keyDown(textarea, { key: 'Tab', shiftKey: true })
    expect(textarea.value).toBe('alpha\nbeta\ngamma')
    expect(onValueChange).toHaveBeenCalled()
  })

  it('auto-indents on Enter, adds indent after braces/colons, and expands matching block pairs', () => {
    render(<CodeEditor defaultValue="function f() {}" tabSize={2} language="ts" />)
    const textarea = getEditorTextarea()

    // Expand between `{|}`
    textarea.setSelectionRange(14, 14)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('function f() {\n  \n}')
    expect(textarea.selectionStart).toBe(17)

    // Enter after Python colon
    fireEvent.change(textarea, { target: { value: '  if ok:' } })
    textarea.setSelectionRange(8, 8)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('  if ok:\n    ')
    expect(textarea.selectionStart).toBe(13)
  })

  it('auto-closes pairs, wraps selections, skips closing chars, deletes empty pairs on Backspace, and ignores word apostrophes', () => {
    render(<CodeEditor defaultValue="" language="js" />)
    const textarea = getEditorTextarea()

    // Auto-close `(`
    textarea.setSelectionRange(0, 0)
    fireEvent.keyDown(textarea, { key: '(' })
    expect(textarea.value).toBe('()')
    expect(textarea.selectionStart).toBe(1)

    // Skip over `)`
    fireEvent.keyDown(textarea, { key: ')' })
    expect(textarea.value).toBe('()')
    expect(textarea.selectionStart).toBe(2)

    // Backspace deletes empty pair when caret is between `(|)`
    textarea.setSelectionRange(1, 1)
    fireEvent.keyDown(textarea, { key: 'Backspace' })
    expect(textarea.value).toBe('')
    expect(textarea.selectionStart).toBe(0)

    // Wrap selection with quotes
    fireEvent.change(textarea, { target: { value: 'hello' } })
    textarea.setSelectionRange(0, 5)
    fireEvent.keyDown(textarea, { key: '"' })
    expect(textarea.value).toBe('"hello"')
    expect(textarea.selectionStart).toBe(1)
    expect(textarea.selectionEnd).toBe(6)

    // Do NOT auto-close apostrophe right after a word character (e.g. `don't`)
    fireEvent.change(textarea, { target: { value: 'don' } })
    textarea.setSelectionRange(3, 3)
    const prevented = !fireEvent.keyDown(textarea, { key: "'" })
    expect(prevented).toBe(false)
    expect(textarea.value).toBe('don')
  })

  it('respects IME composition and invokes onSave on Cmd/Ctrl+S while preventing default', () => {
    const onSave = vi.fn()
    render(<CodeEditor defaultValue="const x = 1" onSave={onSave} />)
    const textarea = getEditorTextarea()

    // IME composition should bypass Tab/Enter interception
    fireEvent.compositionStart(textarea)
    textarea.setSelectionRange(0, 0)
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(textarea.value).toBe('const x = 1')
    fireEvent.compositionEnd(textarea)

    // Ctrl+S triggers onSave and prevents browser save dialog
    const saveEvent = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    })
    textarea.dispatchEvent(saveEvent)
    expect(saveEvent.defaultPrevented).toBe(true)
    expect(onSave).toHaveBeenCalledWith('const x = 1')
  })
})

describe('CodeEditor toolbar actions, diagnostics, and readOnly/disabled states', () => {
  it('copies code with feedback, formats sync & async, and toggles word wrap', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    const onWordWrapChange = vi.fn()
    const onFormat = vi.fn(async (code: string) => `${code.trim()} // formatted`)

    render(
      <CodeEditor
        defaultValue="  const a=1  "
        language="ts"
        onFormat={onFormat}
        onWordWrapChange={onWordWrapChange}
      />
    )

    // Copy
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('  const a=1  ')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    })

    // Async Format
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    await waitFor(() => {
      expect(getEditorTextarea().value).toBe('const a=1 // formatted')
    })

    // Word Wrap toggle
    const wrapBtn = screen.getByRole('button', { name: 'Word wrap' })
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(wrapBtn)
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('true')
    expect(onWordWrapChange).toHaveBeenCalledWith(true)
    expect(getEditorTextarea().wrap).toBe('soft')
  })

  it('renders gutter diagnostic markers, squiggles, active diagnostic banner, and status bar jump badges', () => {
    const diagnostics: readonly CodeEditorDiagnostic[] = [
      {
        line: 1,
        column: 7,
        endColumn: 12,
        severity: 'warning',
        message: 'Unused variable',
        source: 'TS6133'
      },
      { line: 3, column: 1, severity: 'error', message: 'Unexpected token', source: 'JSON' },
      { line: 2, severity: 'info', message: 'Consider const' }
    ]

    render(
      <CodeEditor
        defaultValue={'const alpha = 1\nlet beta = 2\n{ bad'}
        language="typescript"
        diagnostics={diagnostics}
      />
    )

    // Active line is 1 -> shows warning banner with source
    const banner = document.querySelector('[data-slot="diagnostic-banner"]')
    expect(banner?.textContent).toContain('Unused variable')
    expect(banner?.textContent).toContain('TS6133')

    // Squiggle classes present in highlight mirror
    expect(document.querySelector('.kumi-code-squiggle-warning')).toBeTruthy()
    expect(document.querySelector('.kumi-code-squiggle-error')).toBeTruthy()

    // Status bar shows counts and clicking error badge jumps to line 3
    const errorBtn = screen.getByRole('button', { name: '1 error' })
    fireEvent.click(errorBtn)
    expect(screen.getByText('Ln 3, Col 1')).toBeTruthy()
    expect(document.querySelector('[data-slot="diagnostic-banner"]')?.textContent).toContain(
      'Unexpected token'
    )
  })

  it('tracks cursor position, selection count, and enforces readOnly and disabled modes', () => {
    const onCursorChange = vi.fn()
    const { rerender } = render(
      <CodeEditor
        defaultValue={'first line\nsecond line'}
        readOnly
        onFormat={() => 'formatted'}
        onCursorChange={onCursorChange}
      />
    )

    expect(screen.getByText('Read-only')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Format' }) as HTMLButtonElement).disabled).toBe(
      true
    )

    const textarea = getEditorTextarea()
    expect(textarea.readOnly).toBe(true)
    textarea.setSelectionRange(6, 17)
    fireEvent.select(textarea)
    expect(screen.getByText('Ln 1, Col 7')).toBeTruthy()
    expect(screen.getByText('(11 selected, 2 lines)')).toBeTruthy()
    expect(onCursorChange).toHaveBeenCalledWith({ line: 1, column: 7 })

    // Read-only should NOT intercept Tab indent
    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true
    })
    textarea.dispatchEvent(tabEvent)
    expect(tabEvent.defaultPrevented).toBe(false)

    // Disabled state
    rerender(<CodeEditor defaultValue="locked" disabled />)
    expect(getEditorTextarea().disabled).toBe(true)
  })
})

describe('CodeEditor Find & Replace bar', () => {
  it('opens on Cmd/Ctrl+F, toggles case/regex safely, navigates matches, and restores focus on Escape', () => {
    render(<CodeEditor defaultValue={'Foo foo FOO bar'} language="plain" />)
    const textarea = getEditorTextarea()
    textarea.focus()

    // Open Find via Ctrl+F
    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' })

    fireEvent.change(findInput, { target: { value: 'foo' } })
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(document.querySelectorAll('.kumi-code-find-match')).toHaveLength(3)

    // Next & Prev navigation
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(screen.getByText('1 / 3')).toBeTruthy()

    // Toggle Match Case -> only 1 lowercase `foo`
    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    expect(screen.getByText('1 / 1')).toBeTruthy()

    // Toggle Regex & enter invalid regex -> safe inline error state without throwing
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }))
    fireEvent.change(findInput, { target: { value: '[unclosed' } })
    expect(findInput.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Invalid regex')).toBeTruthy()

    // Valid regex match
    fireEvent.change(findInput, { target: { value: 'f\\w+' } })
    expect(screen.getByText('1 / 1')).toBeTruthy()

    // Escape closes find bar and returns focus to editor textarea
    fireEvent.keyDown(findInput, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Find & Replace' })).toBeNull()
    expect(document.activeElement).toBe(textarea)
  })

  it('opens Replace on Cmd/Ctrl+H and performs single Replace and Replace All cleanly', () => {
    render(<CodeEditor defaultValue="cat dog cat bird cat" language="plain" />)
    const textarea = getEditorTextarea()

    fireEvent.keyDown(textarea, { key: 'h', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' })
    const replaceInput = screen.getByRole('textbox', { name: 'Replace…' })

    fireEvent.change(findInput, { target: { value: 'cat' } })
    fireEvent.change(replaceInput, { target: { value: 'fox' } })
    expect(screen.getByText('1 / 3')).toBeTruthy()

    // Replace single match
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(textarea.value).toBe('fox dog cat bird cat')
    expect(screen.getByText('1 / 2')).toBeTruthy()

    // Replace All remaining matches
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }))
    expect(textarea.value).toBe('fox dog fox bird fox')
    expect(screen.getByText('No results')).toBeTruthy()
  })

  it('supports regex capture-group Replace All and literal $& in non-regex Replace All', () => {
    render(<CodeEditor defaultValue="v1 v2" language="plain" />)
    const textarea = getEditorTextarea()

    fireEvent.keyDown(textarea, { key: 'h', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' })
    const replaceInput = screen.getByRole('textbox', { name: 'Replace…' })

    // Regex capture group replacement
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }))
    fireEvent.change(findInput, { target: { value: 'v(\\d+)' } })
    fireEvent.change(replaceInput, { target: { value: 'rel-$1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }))
    expect(textarea.value).toBe('rel-1 rel-2')

    // Turn regex off -> literal `$&` should not expand
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }))
    fireEvent.change(findInput, { target: { value: 'rel-1' } })
    fireEvent.change(replaceInput, { target: { value: '$&' } })
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }))
    expect(textarea.value).toBe('$& rel-2')
  })

  it('pre-populates Find from single-line selection and safely handles zero-length regex patterns', () => {
    render(<CodeEditor defaultValue="alpha beta alpha" language="plain" />)
    const textarea = getEditorTextarea()
    textarea.setSelectionRange(0, 5)

    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' }) as HTMLInputElement // Why: checking input.value on search input.
    expect(findInput.value).toBe('alpha')
    expect(screen.getByText('1 / 2')).toBeTruthy()

    // Zero-length regex pattern like `^` or `a*` must never loop infinitely
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }))
    fireEvent.change(findInput, { target: { value: '^' } })
    expect(screen.getByText('No results')).toBeTruthy()
  })

  it('reliably focuses Replace input on Ctrl+H both from textarea and from an already-open Find bar, and preserves scroll on Replace All', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `const item_${i} = 'target'`).join('\n')
    render(<CodeEditor defaultValue={lines} language="typescript" />)
    const textarea = getEditorTextarea()
    const highlight = document.querySelector('[data-slot="highlight"]') as HTMLElement // Why: asserting synced scroll position on highlight mirror.
    const gutter = document.querySelector('[data-slot="gutter"]') as HTMLElement // Why: asserting synced scroll position on gutter.

    // Case 1: Ctrl+F opens Find and focuses Find input; Ctrl+H inside Find bar mounts and focuses Replace input
    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' })
    expect(document.activeElement).toBe(findInput)

    fireEvent.keyDown(findInput, { key: 'h', ctrlKey: true })
    const replaceInput = screen.getByRole('textbox', { name: 'Replace…' })
    expect(document.activeElement).toBe(replaceInput)

    // Scroll down before Replace All
    textarea.scrollTop = 340
    textarea.scrollLeft = 48
    fireEvent.scroll(textarea)

    fireEvent.change(findInput, { target: { value: 'target' } })
    fireEvent.change(replaceInput, { target: { value: 'updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }))

    expect(textarea.value).toContain("const item_39 = 'updated'")
    expect(textarea.scrollTop).toBe(340)
    expect(textarea.scrollLeft).toBe(48)
    expect(highlight.scrollTop).toBe(340)
    expect(gutter.scrollTop).toBe(340)

    // Case 2: Closing and pressing Ctrl+H directly from textarea focuses Replace input after mount
    fireEvent.keyDown(replaceInput, { key: 'Escape' })
    fireEvent.keyDown(textarea, { key: 'h', ctrlKey: true })
    const remountedReplaceInput = screen.getByRole('textbox', { name: 'Replace…' })
    expect(document.activeElement).toBe(remountedReplaceInput)
  })
})

describe('CodeEditor imperative handle, horizontal & wrap-aware reveal, and gutter/scroll sync', () => {
  it('exposes editorRef focus() and revealRange() with vertical and horizontal scroll sync', () => {
    const handleRef = createRef<CodeEditorHandle>()
    const longLine = `${'a'.repeat(110)}needleToken${'b'.repeat(20)}`
    const doc = ['line 1', 'line 2', 'line 3', longLine, 'line 5'].join('\n')

    render(<CodeEditor editorRef={handleRef} defaultValue={doc} language="plain" />)
    const textarea = getEditorTextarea()
    const highlight = document.querySelector('[data-slot="highlight"]') as HTMLElement // Why: inspecting synchronized horizontal/vertical scroll offsets.
    const gutter = document.querySelector('[data-slot="gutter"]') as HTMLElement // Why: inspecting synchronized gutter scrollTop.

    expect(handleRef.current).not.toBeNull()
    handleRef.current?.focus()
    expect(document.activeElement).toBe(textarea)

    // Reveal exact match at line 4, col 111, length 11 ("needleToken")
    act(() => {
      handleRef.current?.revealRange(4, 111, 11)
    })
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('needleToken')
    expect(screen.getByText('Ln 4, Col 111')).toBeTruthy()
    expect(textarea.scrollTop).toBeGreaterThan(0)
    expect(textarea.scrollLeft).toBeGreaterThan(0)
    expect(highlight.scrollTop).toBe(textarea.scrollTop)
    expect(highlight.scrollLeft).toBe(textarea.scrollLeft)
    expect(gutter.scrollTop).toBe(textarea.scrollTop)
  })

  it('uses wrap-aware vertical offsets when wordWrap is enabled and scrolls horizontally on jumpToMatch', () => {
    const handleRef = createRef<CodeEditorHandle>()
    const doc = [
      'short',
      'very long wrapped line content',
      `prefix_${'x'.repeat(100)}_MATCH_END`
    ].join('\n')

    const { rerender } = render(
      <CodeEditor editorRef={handleRef} defaultValue={doc} language="plain" wordWrap={false} />
    )
    const textarea = getEditorTextarea()
    const highlight = document.querySelector('[data-slot="highlight"]') as HTMLElement // Why: checking scroll sync after match jump and wrap reveal.

    // Find & jump to far-right match scrolls horizontally
    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    const findInput = screen.getByRole('textbox', { name: 'Find…' })
    fireEvent.change(findInput, { target: { value: 'MATCH_END' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(textarea.scrollLeft).toBeGreaterThan(0)
    expect(highlight.scrollLeft).toBe(textarea.scrollLeft)

    // Enable wordWrap and mock wrapped DOM line rect for line 3 at y = 180px from top (scrollTop = 0)
    textarea.scrollTop = 0
    highlight.scrollTop = 0
    rerender(<CodeEditor editorRef={handleRef} defaultValue={doc} language="plain" wordWrap />)
    const line3El = highlight.querySelector<HTMLElement>('[data-code-line="3"]')
    expect(line3El).not.toBeNull()
    vi.spyOn(highlight, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 300,
      bottom: 200,
      width: 300,
      height: 200,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
    if (line3El) {
      vi.spyOn(line3El, 'getBoundingClientRect').mockReturnValue({
        top: 180,
        left: 0,
        right: 300,
        bottom: 240,
        width: 300,
        height: 60,
        x: 0,
        y: 180,
        toJSON: () => ({})
      })
    }

    act(() => {
      handleRef.current?.revealRange(3, 1, 6)
    })
    expect(textarea.scrollTop).toBe(180)
    expect(textarea.scrollLeft).toBe(0)
    expect(highlight.scrollTop).toBe(180)
  })

  it('forwards gutter wheel events to textarea and re-syncs scroll on change, wordWrap toggle, and ResizeObserver', () => {
    const resizeCallbacks: Array<() => void> = []
    class MockResizeObserver {
      private readonly cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
        resizeCallbacks.push(cb)
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
      trigger(): void {
        this.cb()
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    try {
      render(<CodeEditor defaultValue={'line 1\nline 2\nline 3'} language="plain" />)
      const textarea = getEditorTextarea()
      const highlight = document.querySelector('[data-slot="highlight"]') as HTMLElement // Why: asserting synchronized mirror scroll.
      const gutter = document.querySelector('[data-slot="gutter"]') as HTMLElement // Why: firing wheel events and asserting gutter scroll sync.

      // Wheel over gutter scrolls textarea + mirror + gutter
      fireEvent.wheel(gutter, { deltaY: 60, deltaMode: 0 })
      expect(textarea.scrollTop).toBe(60)
      expect(highlight.scrollTop).toBe(60)
      expect(gutter.scrollTop).toBe(60)

      // handleTextareaChange re-syncs drifted mirror scroll
      textarea.scrollTop = 95
      highlight.scrollTop = 0
      fireEvent.change(textarea, { target: { value: 'line 1\nline 2\nline 3\nline 4' } })
      expect(highlight.scrollTop).toBe(95)
      expect(gutter.scrollTop).toBe(95)

      // ResizeObserver callback re-syncs mirror scroll
      textarea.scrollTop = 140
      highlight.scrollTop = 0
      for (const cb of resizeCallbacks) {
        cb()
      }
      expect(highlight.scrollTop).toBe(140)
      expect(gutter.scrollTop).toBe(140)

      // Toggling wordWrap re-syncs mirror scroll
      textarea.scrollTop = 175
      highlight.scrollTop = 0
      fireEvent.click(screen.getByRole('button', { name: 'Word wrap' }))
      expect(highlight.scrollTop).toBe(175)
      expect(gutter.scrollTop).toBe(175)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('CodeEditor audit hardening (clipboard, async format, multi-line diagnostics, a11y, RTL, Find clearance)', () => {
  it('never fakes copied feedback when navigator.clipboard is missing or writeText rejects', async () => {
    const originalClipboard = navigator.clipboard
    try {
      // Case 1: Clipboard API missing
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined
      })
      const first = render(<CodeEditor defaultValue="const a = 1" language="ts" />)
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
      await act(async () => {
        await Promise.resolve()
      })
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
      first.unmount()

      // Case 2: Clipboard writeText rejects
      const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText }
      })
      render(<CodeEditor defaultValue="const b = 2" language="ts" />)
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
      expect(writeText).toHaveBeenCalledWith('const b = 2')
      await act(async () => {
        await Promise.resolve()
      })
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard
      })
    }
  })

  it('catches async and sync onFormat errors cleanly and discards stale async format results after newer edits', async () => {
    const onFormatError = vi.fn()
    let resolveSlowFormat: ((value: string) => void) | undefined
    const slowFormat = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveSlowFormat = resolve
        })
    )

    const { rerender } = render(
      <CodeEditor
        defaultValue="const a = 1"
        language="ts"
        onFormat={slowFormat}
        onFormatError={onFormatError}
      />
    )

    const formatBtn = screen.getByRole('button', { name: 'Format' }) as HTMLButtonElement // Why: checking disabled state during async format.
    fireEvent.click(formatBtn)
    expect(formatBtn.disabled).toBe(true)

    // User types newer edit while slow formatter is in-flight
    const textarea = getEditorTextarea()
    fireEvent.change(textarea, { target: { value: 'const a = 1\nconst newer = 2' } })
    expect(textarea.value).toBe('const a = 1\nconst newer = 2')

    // Slow formatter finishes with stale output -> MUST NOT overwrite newer user keystrokes
    await act(async () => {
      resolveSlowFormat?.('const a = 1; // stale formatted')
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(formatBtn.disabled).toBe(false)
    })
    expect(textarea.value).toBe('const a = 1\nconst newer = 2')
    expect(onFormatError).not.toHaveBeenCalled()

    // Async rejection is caught cleanly without unhandled rejection and resets formatting state
    const formatFailure = new Error('Formatter crashed')
    const rejectingFormat = vi.fn(() => Promise.reject(formatFailure))
    rerender(
      <CodeEditor
        defaultValue="const a = 1"
        language="ts"
        onFormat={rejectingFormat}
        onFormatError={onFormatError}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    await waitFor(() => {
      expect(onFormatError).toHaveBeenCalledWith(formatFailure)
    })
    expect((screen.getByRole('button', { name: 'Format' }) as HTMLButtonElement).disabled).toBe(
      false
    )

    // Sync throw is also caught cleanly
    const syncError = new Error('Sync parse fail')
    rerender(
      <CodeEditor
        defaultValue="const a = 1"
        language="ts"
        onFormat={() => {
          throw syncError
        }}
        onFormatError={onFormatError}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect(onFormatError).toHaveBeenCalledWith(syncError)
  })

  it('highlights all lines [line..endLine] for multi-line diagnostics, exposes gutter button outside aria-hidden, and localizes diagnosticLocation', () => {
    const diagnostics: readonly CodeEditorDiagnostic[] = [
      {
        line: 1,
        column: 10,
        endLine: 3,
        endColumn: 11,
        severity: 'error',
        message: 'Unclosed block',
        source: 'TS1005'
      }
    ]
    const doc = ['function broken() {', '  const x = 1', '  return x', 'const ok = 2'].join('\n')

    render(
      <CodeEditor
        defaultValue={doc}
        language="typescript"
        diagnostics={diagnostics}
        labels={{
          diagnosticLocation: (line, col, endLine) =>
            endLine && endLine > line ? `L${line}:${col ?? 1}..L${endLine}` : `L${line}:${col ?? 1}`
        }}
      />
    )

    // Counted once in status bar
    expect(screen.getByRole('button', { name: '1 error' })).toBeTruthy()

    // Status bar does NOT use role="status" (avoids keystroke live-region spam)
    const statusBar = document.querySelector('[data-slot="status-bar"]')
    expect(statusBar?.getAttribute('role')).not.toBe('status')

    // All lines 1..3 highlighted with data-diagnostic="error" and squiggles; line 4 unaffected
    for (const ln of [1, 2, 3]) {
      const codeLine = document.querySelector(`[data-code-line="${ln}"]`)
      expect(codeLine?.getAttribute('data-diagnostic')).toBe('error')
      expect(codeLine?.querySelector('.kumi-code-squiggle-error')).toBeTruthy()
    }
    const line4 = document.querySelector('[data-code-line="4"]')
    expect(line4?.getAttribute('data-diagnostic')).toBeNull()
    expect(line4?.querySelector('.kumi-code-squiggle-error')).toBeNull()

    // Gutter rows 1..3 also reflect data-diagnostic="error"
    const gutterRows = document.querySelectorAll('.kumi-code-gutter-row')
    expect(gutterRows[0]?.getAttribute('data-diagnostic')).toBe('error')
    expect(gutterRows[1]?.getAttribute('data-diagnostic')).toBe('error')
    expect(gutterRows[2]?.getAttribute('data-diagnostic')).toBe('error')
    expect(gutterRows[3]?.getAttribute('data-diagnostic')).toBeNull()

    // Gutter diagnostic button is NOT nested inside aria-hidden="true"
    const diagBtn = screen.getByRole('button', { name: 'Line 1 (error): Unclosed block' })
    expect(diagBtn.closest('[aria-hidden="true"]')).toBeNull()

    // Custom diagnosticLocation label is rendered in banner, including when caret sits on line 2
    const banner = document.querySelector('[data-slot="diagnostic-banner"]')
    expect(banner?.textContent).toContain('L1:10..L3')
    const textarea = getEditorTextarea()
    textarea.setSelectionRange(24, 24)
    fireEvent.select(textarea)
    expect(document.querySelector('[data-slot="diagnostic-banner"]')?.textContent).toContain(
      'Unclosed block'
    )
  })

  it('pins code editing and highlight stage to dir="ltr" inside RTL chrome and adds RTL chevron mirror class', () => {
    render(
      <KumiProvider dir="rtl">
        <CodeEditor defaultValue="const x = 100_000" language="ts" data-testid="rtl-editor" />
      </KumiProvider>
    )

    const root = screen.getByTestId('rtl-editor')
    const stage = root.querySelector('[data-slot="editor"]')
    const highlight = root.querySelector('[data-slot="highlight"]')
    const textarea = getEditorTextarea()

    expect(root.getAttribute('dir')).toBe('rtl')
    expect(stage?.getAttribute('dir')).toBe('ltr')
    expect(highlight?.getAttribute('dir')).toBe('ltr')
    expect(textarea.getAttribute('dir')).toBe('ltr')

    // Open Find bar -> collapsed Replace chevron carries RTL mirror class
    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    const toggleReplaceBtn = screen.getByRole('button', { name: 'Toggle replace' })
    expect(toggleReplaceBtn.querySelector('.kumi-code-find-chevron-collapsed')).toBeTruthy()
  })

  it('disables Find input and all Find-row controls when disabled={true} and reserves top clearance when Find bar is open', () => {
    const { rerender } = render(<CodeEditor defaultValue={'alpha beta\nalpha gamma'} />)
    const textarea = getEditorTextarea()
    const body = document.querySelector('[data-slot="body"]') as HTMLElement // Why: inspecting data-find-open and custom property style.

    expect(body.getAttribute('data-find-open')).toBeNull()

    // Open Find bar
    fireEvent.keyDown(textarea, { key: 'f', ctrlKey: true })
    expect(body.getAttribute('data-find-open')).toBe('find')

    const findInput = screen.getByRole('textbox', { name: 'Find…' }) as HTMLInputElement // Why: checking disabled state on find input.
    fireEvent.change(findInput, { target: { value: 'alpha' } })
    expect(screen.getByText('1 / 2')).toBeTruthy()

    // Expand Replace row -> body reflects replace clearance mode
    fireEvent.click(screen.getByRole('button', { name: 'Toggle replace' }))
    expect(body.getAttribute('data-find-open')).toBe('replace')

    // Toggle disabled={true} while Find bar is open -> find input and ALL find-row buttons become disabled
    rerender(<CodeEditor defaultValue={'alpha beta\nalpha gamma'} disabled />)
    expect((screen.getByRole('textbox', { name: 'Find…' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Match case' }) as HTMLButtonElement).disabled).toBe(
      true
    )
    expect(
      (screen.getByRole('button', { name: 'Use regular expression' }) as HTMLButtonElement).disabled
    ).toBe(true)
    expect(
      (screen.getByRole('button', { name: 'Previous match' }) as HTMLButtonElement).disabled
    ).toBe(true)
    expect((screen.getByRole('button', { name: 'Next match' }) as HTMLButtonElement).disabled).toBe(
      true
    )
    expect(
      (screen.getByRole('button', { name: 'Close find bar' }) as HTMLButtonElement).disabled
    ).toBe(true)

    // Escape should NOT close Find bar while disabled
    fireEvent.keyDown(findInput, { key: 'Escape' })
    expect(screen.getByRole('region', { name: 'Find & Replace' })).toBeTruthy()

    // Re-enable and close -> clearance attribute removed
    rerender(<CodeEditor defaultValue={'alpha beta\nalpha gamma'} disabled={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close find bar' }))
    expect(body.getAttribute('data-find-open')).toBeNull()
  })

  it('preserves exact UTF-16 match and replace offsets after Unicode characters that expand under toLowerCase (e.g. İ)', () => {
    const code = 'İstanbul İZMİR foo FOO (a+b)[0]'
    const result = findCodeMatches(code, 'foo', false, false)
    expect(result.invalidRegex).toBe(false)
    expect(result.matches).toHaveLength(2)
    for (const match of result.matches) {
      expect(code.slice(match.start, match.end).toLowerCase()).toBe('foo')
    }
    expect(replaceAllCodeMatches(code, 'foo', 'bar', false, false)).toBe(
      'İstanbul İZMİR bar bar (a+b)[0]'
    )

    // Regex metacharacters in literal case-insensitive search stay strictly literal
    const literalMeta = findCodeMatches(code, '(a+b)[0]', false, false)
    expect(literalMeta.matches).toHaveLength(1)
    expect(code.slice(literalMeta.matches[0]?.start, literalMeta.matches[0]?.end)).toBe('(a+b)[0]')
  })

  it('guards against catastrophic nested-quantifier regexes and caps zero-length regex steps on large inputs', () => {
    const evilInput = `${'a'.repeat(40)}!`
    const nested = findCodeMatches(evilInput, '(a+)+b', false, true)
    expect(nested.invalidRegex).toBe(true)
    expect(nested.matches).toEqual([])
    expect(replaceAllCodeMatches(evilInput, '(a+)+b', 'x', false, true)).toBe(evilInput)

    // Deeply nested groups with quantifiers are also rejected safely
    expect(findCodeMatches(evilInput, '((a*)+)b', false, true).invalidRegex).toBe(true)

    // Safe regexes with capture groups & non-nested quantifiers continue working cleanly
    const safe = findCodeMatches('v1 v2', 'v(\\d+)', false, true)
    expect(safe.invalidRegex).toBe(false)
    expect(safe.matches).toHaveLength(2)
    expect(replaceAllCodeMatches('v1 v2', 'v(\\d+)', 'rel-$1', false, true)).toBe('rel-1 rel-2')

    // Large input with zero-length matches terminates quickly due to step cap
    const huge = 'x'.repeat(50_000)
    const zeroWidth = findCodeMatches(huge, '(?=z)', false, true)
    expect(zeroWidth.invalidRegex).toBe(false)
    expect(zeroWidth.matches).toEqual([])
  })

  it('allows safe bounded-quantifier regexes like IPv4 while rejecting overlapping alternation and nested unbounded ReDoS patterns', () => {
    const ipDoc = 'gateway=192.168.1.10 backup=10.0.0.1 host=localhost'
    const ipv4 = findCodeMatches(ipDoc, '(\\d{1,3}\\.){3}\\d{1,3}', false, true)
    expect(ipv4.invalidRegex).toBe(false)
    expect(ipv4.matches).toHaveLength(2)
    expect(ipDoc.slice(ipv4.matches[0]?.start, ipv4.matches[0]?.end)).toBe('192.168.1.10')
    expect(ipDoc.slice(ipv4.matches[1]?.start, ipv4.matches[1]?.end)).toBe('10.0.0.1')

    // Other common safe patterns (IPv6, string literals, disjoint alternation) remain allowed
    expect(
      findCodeMatches(
        '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
        '([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}',
        false,
        true
      ).invalidRegex
    ).toBe(false)
    expect(
      findCodeMatches('"hello \\"world\\""', '"([^"\\\\]|\\\\.)*"', false, true).invalidRegex
    ).toBe(false)
    expect(findCodeMatches('foobarfoo', '(foo|bar)+', false, true).invalidRegex).toBe(false)

    // Overlapping alternation with unbounded quantifier and nested unbounded quantifiers are rejected
    const evilInput = `${'a'.repeat(40)}!`
    expect(findCodeMatches(evilInput, '(a|a)+$', false, true).invalidRegex).toBe(true)
    expect(findCodeMatches(evilInput, '(a|aa)+', false, true).invalidRegex).toBe(true)
    expect(findCodeMatches(evilInput, '([a-z]+)+', false, true).invalidRegex).toBe(true)
    expect(findCodeMatches(evilInput, '(a|A)+$', false, true).invalidRegex).toBe(true)
    expect(findCodeMatches(evilInput, '(\\d{1,3})+', false, true).invalidRegex).toBe(true)
  })

  it('supports WCAG 2.1.2 Escape -> Tab one-shot exit and Ctrl+M Tab-Focus toggle without breaking normal indentation', () => {
    render(<CodeEditor defaultValue="alpha" data-testid="tab-escape-editor" />)
    const root = screen.getByTestId('tab-escape-editor')
    const textarea = getEditorTextarea()
    textarea.focus()
    textarea.setSelectionRange(0, 0)

    const dispatchKey = (init: KeyboardEventInit): KeyboardEvent => {
      const evt = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      act(() => {
        textarea.dispatchEvent(evt)
      })
      return evt
    }

    // Normal Tab indents and prevents default
    const indentTab = dispatchKey({ key: 'Tab' })
    expect(indentTab.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('  alpha')

    // Escape arms one-shot focus exit -> next Tab does NOT preventDefault or insert spaces
    fireEvent.keyDown(textarea, { key: 'Escape' })
    const escapedTab = dispatchKey({ key: 'Tab' })
    expect(escapedTab.defaultPrevented).toBe(false)
    expect(textarea.value).toBe('  alpha')

    // Subsequent Tab resumes indentation automatically after one-shot consumption
    textarea.setSelectionRange(0, 0)
    const resumedTab = dispatchKey({ key: 'Tab' })
    expect(resumedTab.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('    alpha')

    // Escape -> Shift -> Shift+Tab preserves one-shot arm through modifier key
    fireEvent.keyDown(textarea, { key: 'Escape' })
    fireEvent.keyDown(textarea, { key: 'Shift', shiftKey: true })
    const shiftEscapedTab = dispatchKey({ key: 'Tab', shiftKey: true })
    expect(shiftEscapedTab.defaultPrevented).toBe(false)
    expect(textarea.value).toBe('    alpha')

    // Arrow navigation clears the one-shot Escape arm
    fireEvent.keyDown(textarea, { key: 'Escape' })
    fireEvent.keyDown(textarea, { key: 'ArrowRight' })
    const afterArrowTab = dispatchKey({ key: 'Tab' })
    expect(afterArrowTab.defaultPrevented).toBe(true)

    // Blur clears the one-shot Escape arm
    fireEvent.keyDown(textarea, { key: 'Escape' })
    fireEvent.blur(textarea)
    textarea.focus()
    const afterBlurTab = dispatchKey({ key: 'Tab' })
    expect(afterBlurTab.defaultPrevented).toBe(true)

    // Ctrl+M toggles persistent Tab-Focus mode
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(false)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(false)

    fireEvent.keyDown(textarea, { key: 'm', ctrlKey: true })
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(true)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(true)

    const valueBeforeToggleTab = textarea.value
    const toggleTab1 = dispatchKey({ key: 'Tab' })
    expect(toggleTab1.defaultPrevented).toBe(false)
    expect(textarea.value).toBe(valueBeforeToggleTab)

    const toggleTab2 = dispatchKey({ key: 'Tab', shiftKey: true })
    expect(toggleTab2.defaultPrevented).toBe(false)
    expect(textarea.value).toBe(valueBeforeToggleTab)

    // Second Ctrl+M turns Tab-Focus mode back off
    fireEvent.keyDown(textarea, { key: 'm', ctrlKey: true })
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(false)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(false)
    const afterToggleOffTab = dispatchKey({ key: 'Tab' })
    expect(afterToggleOffTab.defaultPrevented).toBe(true)
  })

  it('guards onSave on Cmd/Ctrl+S when readOnly is true', () => {
    const onSave = vi.fn()
    render(<CodeEditor defaultValue="const locked = true" readOnly onSave={onSave} />)
    const textarea = getEditorTextarea()

    const saveEvt = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    })
    act(() => {
      textarea.dispatchEvent(saveEvt)
    })
    expect(saveEvt.defaultPrevented).toBe(true)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('attempts execCommand insertText when focused to preserve native undo and falls back cleanly on failure', () => {
    const onValueChange = vi.fn()
    render(<CodeEditor defaultValue="abc" onValueChange={onValueChange} />)
    const textarea = getEditorTextarea()
    textarea.focus()
    textarea.setSelectionRange(0, 0)

    const originalExecCommand = document.execCommand
    const execMock = vi.fn((command: string, _showUi?: boolean, text?: string) => {
      if (command === 'insertText' && typeof text === 'string') {
        const start = textarea.selectionStart
        const end = textarea.selectionEnd
        const next = textarea.value.slice(0, start) + text + textarea.value.slice(end)
        fireEvent.change(textarea, {
          target: {
            value: next,
            selectionStart: start + text.length,
            selectionEnd: start + text.length
          }
        })
        return true
      }
      return false
    })
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execMock
    })

    try {
      fireEvent.keyDown(textarea, { key: 'Tab' })
      expect(execMock).toHaveBeenCalledWith('insertText', false, '  ')
      expect(textarea.value).toBe('  abc')
      expect(onValueChange).toHaveBeenCalledTimes(1)
      expect(onValueChange).toHaveBeenLastCalledWith('  abc')

      // Throwing execCommand falls back cleanly to controlled state update
      execMock.mockImplementationOnce(() => {
        throw new Error('execCommand blocked')
      })
      textarea.setSelectionRange(5, 5)
      fireEvent.keyDown(textarea, { key: '(' })
      expect(textarea.value).toBe('  abc()')
      expect(textarea.selectionStart).toBe(6)
      expect(onValueChange).toHaveBeenLastCalledWith('  abc()')
    } finally {
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: originalExecCommand
      })
    }
  })

  it('renders cleanly during SSR renderToString without DOM access errors', () => {
    const html = renderToString(
      <CodeEditor
        defaultValue={'const greeting = "hello"\nconsole.log(greeting)'}
        language="typescript"
        density="compact"
        diagnostics={[{ line: 1, severity: 'warning', message: 'Unused constant' }]}
      />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-density="compact"')
    expect(html).toContain('data-slot="toolbar"')
    expect(html).toContain('data-slot="gutter"')
    expect(html).toContain('data-slot="textarea"')
    expect(html).toContain('data-slot="status-bar"')
    expect(html).toContain('greeting')
  })
})
