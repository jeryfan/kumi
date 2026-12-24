// Unit and interaction tests for @jeryfan/kumi/code-editor (CodeEditor and FindReplaceBar).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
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
    render(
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
    expect(region.getAttribute('data-kumi-density')).toBe('compact')
    expect(region.getAttribute('dir')).toBe('rtl')
    expect(region.className).toBe('custom-root')
    expect(region.querySelector('[data-slot="toolbar"]')?.className).toBe('custom-toolbar')
    expect(region.querySelector('[data-slot="textarea"]')?.className).toBe('custom-textarea')
    expect(region.querySelector('[data-slot="status-bar"]')?.className).toBe('custom-status')
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeTruthy()
    expect(screen.getByText('Espacios: 2')).toBeTruthy()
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
