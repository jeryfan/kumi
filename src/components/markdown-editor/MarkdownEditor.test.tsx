// Unit and interaction tests for @jeryfan/kumi/markdown-editor (parser, renderer, toolbar, slash menu, outline, checklists, and contracts).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef, useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  computeMarkdownStats,
  extractMarkdownHeadings,
  MarkdownEditor,
  OutlinePanel,
  renderMarkdownBlocks,
  sanitizeMarkdownUrl,
  SlashMenu,
  toggleMarkdownTaskAtLine,
  type MarkdownEditorMode,
  type MarkdownSlashCommand
} from './index.js'

afterEach(cleanup)

function getEditorTextarea(): HTMLTextAreaElement {
  const el = screen.getByRole('textbox', { name: 'Markdown source' })
  if (!(el instanceof HTMLTextAreaElement)) {
    throw new Error('Expected Markdown source textbox to be an HTMLTextAreaElement')
  }
  return el
}

function ControlledModeHarness() {
  const [mode, setMode] = useState<MarkdownEditorMode>('write')
  return (
    <MarkdownEditor
      defaultValue="# Live Doc"
      mode={mode}
      onModeChange={setMode}
      renderPreview={(md) => <div data-testid="custom-preview">Custom: {md}</div>}
    />
  )
}

describe('markdownRenderer pure utilities', () => {
  it('extracts H1-H6 headings with deterministic deduplicated slugs and ignores fenced code blocks', () => {
    const doc = [
      '# Project Overview',
      '',
      '```md',
      '# Not a heading inside backticks',
      '## Also ignored',
      '```',
      '',
      '~~~bash',
      '# Ignored inside tilde fence',
      '~~~',
      '',
      '## **Architecture** `v2`',
      '### Setup',
      '### Setup',
      '#### Deep Detail'
    ].join('\n')

    const headings = extractMarkdownHeadings(doc)
    expect(headings).toEqual([
      { id: 'project-overview', level: 1, text: 'Project Overview', line: 1 },
      { id: 'architecture-v2', level: 2, text: 'Architecture v2', line: 12 },
      { id: 'setup', level: 3, text: 'Setup', line: 13 },
      { id: 'setup-1', level: 3, text: 'Setup', line: 14 },
      { id: 'deep-detail', level: 4, text: 'Deep Detail', line: 15 }
    ])
  })

  it('computes CJK-aware word count, char count, lines, and reading time', () => {
    expect(computeMarkdownStats('')).toEqual({
      words: 0,
      chars: 0,
      lines: 0,
      readingTimeMinutes: 0
    })

    const mixed = '使用 Kumi 编辑器\nWrite docs quickly'
    const stats = computeMarkdownStats(mixed)
    // 2 Han ("使用") + 1 Latin ("Kumi") + 3 Han ("编辑器") + 3 Latin ("Write", "docs", "quickly") = 9
    expect(stats.words).toBe(9)
    expect(stats.chars).toBe(mixed.length)
    expect(stats.lines).toBe(2)
    expect(stats.readingTimeMinutes).toBe(1)

    const longEnglish = Array.from({ length: 450 }, () => 'word').join(' ')
    expect(computeMarkdownStats(longEnglish).readingTimeMinutes).toBe(3)
  })

  it('toggles task list checkboxes cleanly at a specific line index', () => {
    const src = '- [ ] First\n- [x] Second\n  * [ ] Nested\nRegular line'
    const checkedFirst = toggleMarkdownTaskAtLine(src, 0, true)
    expect(checkedFirst).toBe('- [x] First\n- [x] Second\n  * [ ] Nested\nRegular line')

    const uncheckedSecond = toggleMarkdownTaskAtLine(checkedFirst, 1, false)
    expect(uncheckedSecond).toBe('- [x] First\n- [ ] Second\n  * [ ] Nested\nRegular line')

    const checkedNested = toggleMarkdownTaskAtLine(uncheckedSecond, 2)
    expect(checkedNested).toBe('- [x] First\n- [ ] Second\n  * [x] Nested\nRegular line')

    expect(toggleMarkdownTaskAtLine(src, 3, true)).toBe(src)
    expect(toggleMarkdownTaskAtLine(src, 99, true)).toBe(src)
  })

  it('strictly enforces the URL allowlist and blocks XSS vectors', () => {
    expect(sanitizeMarkdownUrl('https://kumi.dev/docs', 'link')).toBe('https://kumi.dev/docs')
    expect(sanitizeMarkdownUrl('http://example.com', 'link')).toBe('http://example.com')
    expect(sanitizeMarkdownUrl('mailto:team@kumi.dev', 'link')).toBe('mailto:team@kumi.dev')
    expect(sanitizeMarkdownUrl('/guides/intro', 'link')).toBe('/guides/intro')
    expect(sanitizeMarkdownUrl('#architecture', 'link')).toBe('#architecture')

    expect(sanitizeMarkdownUrl('javascript:alert(1)', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('  JaVaScRiPt:alert(1)', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('&#106;avascript:alert(1)', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('vbscript:msgbox(1)', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('//evil.example/hijack', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('/\\evil.example/hijack', 'link')).toBeUndefined()
    expect(sanitizeMarkdownUrl('/&#92;evil.example/hijack', 'link')).toBeUndefined()

    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>', 'image')).toBeUndefined()
    expect(
      sanitizeMarkdownUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+', 'image')
    ).toBeUndefined()
    expect(sanitizeMarkdownUrl('javascript:alert(1)', 'image')).toBeUndefined()
    expect(sanitizeMarkdownUrl('https://cdn.kumi.dev/hero.png', 'image')).toBe(
      'https://cdn.kumi.dev/hero.png'
    )
  })

  it('renders GFM blocks, indented code, GitHub callouts, tables, safe links/images, and quote-aware sanitized highlightCode HTML', () => {
    const md = [
      '# Welcome',
      '',
      'Paragraph with **bold**, *italic*, ~~strike~~, `inline`, [Safe](https://kumi.dev) and [Evil](javascript:alert(1)).',
      '',
      '![BadImg](data:text/html,<script>alert(1)</script>) ![GoodImg](https://cdn.kumi.dev/a.png)',
      '',
      '> [!WARNING]',
      '> Watch out for breaking changes.',
      '',
      '| Feature | Status |',
      '| :--- | ---: |',
      '| Tables | Ready |',
      '',
      '    const indented = 42',
      '',
      '```ts',
      'const x = 1',
      '```',
      '',
      '---'
    ].join('\n')

    const { container } = render(
      <div>
        {renderMarkdownBlocks(md, {
          highlightCode: () =>
            '<span class="tok-kw" data-op="a>b" onclick="alert(1)" style="color: var(--kumi-info); background: url(javascript:alert(1))">const</span><script>alert(1)</script> x = 1<img src="x" onerror="alert(1)" />'
        })}
      </div>
    )

    const heading = container.querySelector('h1')
    expect(heading?.id).toBe('welcome')
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('em')?.textContent).toBe('italic')
    expect(container.querySelector('del')?.textContent).toBe('strike')

    const links = container.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute('href')).toBe('https://kumi.dev')
    expect(container.textContent).toContain('Evil')

    const images = container.querySelectorAll('img')
    expect(images).toHaveLength(1)
    expect(images[0]?.getAttribute('src')).toBe('https://cdn.kumi.dev/a.png')

    const callout = container.querySelector('[data-callout="warning"]')
    expect(callout).not.toBeNull()
    expect(callout?.textContent).toContain('Warning')
    expect(callout?.textContent).toContain('Watch out for breaking changes.')

    expect(container.querySelector('table')).not.toBeNull()
    expect(container.querySelector('th')?.textContent).toBe('Feature')
    expect(container.querySelector('hr')).not.toBeNull()
    expect(container.querySelectorAll('pre code')).toHaveLength(2)

    // Sanitized highlightCode check: script/img/onclick/url() stripped, safe span class, data-op="a>b" & color preserved
    expect(container.querySelector('script')).toBeNull()
    const kwSpan = container.querySelector('code span.tok-kw')
    expect(kwSpan).not.toBeNull()
    expect(kwSpan?.textContent).toBe('const')
    expect(kwSpan?.getAttribute('data-op')).toBe('a>b')
    expect(kwSpan?.getAttribute('onclick')).toBeNull()
    expect(kwSpan?.getAttribute('style')).toContain('color')
    expect(kwSpan?.getAttribute('style')).not.toContain('javascript:')
  })
})

describe('MarkdownEditor interactions', () => {
  it('applies toolbar formatting actions and keyboard shortcuts', () => {
    const onSave = vi.fn()
    render(<MarkdownEditor defaultValue="Hello world" onSave={onSave} />)

    const textarea = getEditorTextarea()
    textarea.focus()
    textarea.setSelectionRange(6, 11)

    fireEvent.click(screen.getByRole('button', { name: 'Bold (Ctrl+B)' }))
    expect(textarea.value).toBe('Hello **world**')

    // Clicking Bold again toggles bold delimiters off cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Bold (Ctrl+B)' }))
    expect(textarea.value).toBe('Hello world')

    fireEvent.click(screen.getByRole('button', { name: 'Bold (Ctrl+B)' }))
    expect(textarea.value).toBe('Hello **world**')

    // Apply Heading 2 to current line
    fireEvent.click(screen.getByRole('button', { name: 'Heading 2' }))
    expect(textarea.value).toBe('## Hello **world**')

    // Ctrl+S triggers onSave with current value
    fireEvent.keyDown(textarea, { key: 's', ctrlKey: true })
    expect(onSave).toHaveBeenCalledWith('## Hello **world**')

    // Ctrl+I wraps selected text
    textarea.setSelectionRange(3, 8)
    fireEvent.keyDown(textarea, { key: 'i', ctrlKey: true })
    expect(textarea.value).toBe('## *Hello* **world**')

    // Ctrl+K inserts markdown link
    textarea.setSelectionRange(3, 10)
    fireEvent.keyDown(textarea, { key: 'k', ctrlKey: true })
    expect(textarea.value).toBe('## [*Hello*](https://) **world**')

    // Table and Divider toolbar actions insert valid Markdown blocks
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    fireEvent.click(screen.getByRole('button', { name: 'Horizontal divider' }))
    expect(textarea.value).toContain('\n\n---\n')
  })

  it('supports Tab/Shift+Tab indent & outdent and Enter list continuation with empty-item exit', () => {
    render(<MarkdownEditor defaultValue="- First item" />)
    const textarea = getEditorTextarea()
    textarea.focus()
    textarea.setSelectionRange(12, 12)

    // Enter continues unordered list
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('- First item\n- ')

    // Pressing Enter again on empty "- " exits list cleanly
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('- First item\n')

    // Task list continuation
    fireEvent.change(textarea, { target: { value: '- [ ] Ship editor', selectionStart: 17 } })
    textarea.setSelectionRange(17, 17)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('- [ ] Ship editor\n- [ ] ')

    // Ordered list continuation increments number
    fireEvent.change(textarea, { target: { value: '1. Step one', selectionStart: 11 } })
    textarea.setSelectionRange(11, 11)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('1. Step one\n2. ')

    // Tab indents and Shift+Tab outdents multi-line selection
    textarea.setSelectionRange(0, 15)
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(textarea.value).toBe('  1. Step one\n  2. ')

    fireEvent.keyDown(textarea, { key: 'Tab', shiftKey: true })
    expect(textarea.value).toBe('1. Step one\n2. ')
  })

  it('opens, filters, navigates, and inserts blocks from the "/" slash command menu', () => {
    const customCommands: readonly MarkdownSlashCommand[] = [
      {
        id: 'api-badge',
        label: 'API Endpoint',
        description: 'Insert REST route template',
        keywords: ['rest', 'route'],
        insertText: '`GET /api/v1/{{cursor}}`'
      }
    ]
    render(<MarkdownEditor defaultValue="" slashCommands={customCommands} />)

    const textarea = getEditorTextarea()

    // Does NOT open for a slash inside a URL
    fireEvent.change(textarea, { target: { value: 'https://kumi.dev/docs', selectionStart: 21 } })
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()

    // Opens at line start
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    const menu = screen.getByRole('listbox', { name: 'Insert block' })
    expect(menu).toBeTruthy()
    expect(within(menu).getByRole('option', { name: /Heading 1/i })).toBeTruthy()
    expect(within(menu).getByRole('option', { name: /API Endpoint/i })).toBeTruthy()

    // Filter as user types "/call"
    fireEvent.change(textarea, { target: { value: '/call', selectionStart: 5 } })
    const filteredOptions = within(menu).getAllByRole('option')
    expect(filteredOptions).toHaveLength(1)
    expect(filteredOptions[0]?.textContent).toContain('Callout')

    // Enter inserts the Callout block and closes the menu
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('> [!NOTE]\n> ')
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()

    // Escape closes the slash menu without modifying text
    fireEvent.change(textarea, { target: { value: 'hello /t', selectionStart: 8 } })
    expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeTruthy()
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()

    // ArrowDown + Enter selects second command when unfiltered
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('## ')
  })

  it('switches Write / Split / Preview modes in controlled usage and supports custom renderPreview', () => {
    render(<ControlledModeHarness />)
    expect(screen.getByRole('textbox', { name: 'Markdown source' })).toBeTruthy()
    expect(screen.queryByTestId('custom-preview')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'Split' }))
    expect(screen.getByRole('textbox', { name: 'Markdown source' })).toBeTruthy()
    expect(screen.getByTestId('custom-preview').textContent).toBe('Custom: # Live Doc')

    fireEvent.click(screen.getByRole('radio', { name: 'Preview' }))
    expect(screen.queryByRole('textbox', { name: 'Markdown source' })).toBeNull()
    expect(screen.getByTestId('custom-preview')).toBeTruthy()
  })

  it('toggles interactive checklist items in preview directly in Markdown source without native checkboxes', () => {
    const onValueChange = vi.fn()
    const { container, rerender } = render(
      <MarkdownEditor
        defaultValue={'# Tasks\n- [ ] Write specs\n- [x] Review PR'}
        defaultMode="split"
        onValueChange={onValueChange}
      />
    )

    // Zero native <input type="checkbox"> controls
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0)

    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]?.getAttribute('aria-checked')).toBe('false')
    expect(checkboxes[1]?.getAttribute('aria-checked')).toBe('true')

    const firstBox = checkboxes[0]
    if (!firstBox) throw new Error('Expected first checkbox')
    fireEvent.click(firstBox)
    expect(onValueChange).toHaveBeenLastCalledWith('# Tasks\n- [x] Write specs\n- [x] Review PR')
    expect(getEditorTextarea().value).toBe('# Tasks\n- [x] Write specs\n- [x] Review PR')
    expect(screen.getAllByRole('checkbox')[0]?.getAttribute('aria-checked')).toBe('true')

    // Read-only disables checklist mutation
    rerender(
      <MarkdownEditor
        value={'# Tasks\n- [ ] Locked'}
        defaultMode="preview"
        readOnly
        onValueChange={onValueChange}
      />
    )
    const lockedBox = screen.getByRole('checkbox')
    expect(lockedBox.hasAttribute('disabled')).toBe(true)
  })

  it('renders collapsible TOC Outline sidebar for H1-H3 and jumps editor & preview on click', () => {
    const doc = [
      '# Intro',
      'Paragraph text',
      '## Architecture',
      '### Renderer',
      '#### Ignored H4'
    ].join('\n')
    const scrollIntoViewMock = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock

    render(<MarkdownEditor defaultValue={doc} defaultMode="split" />)
    expect(screen.queryByRole('complementary', { name: 'Outline' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Toggle outline' }))
    const outline = screen.getByRole('complementary', { name: 'Outline' })
    expect(outline).toBeTruthy()

    const outlineButtons = within(outline).getAllByRole('button')
    expect(outlineButtons.map((b) => b.textContent)).toEqual(['Intro', 'Architecture', 'Renderer'])

    fireEvent.click(within(outline).getByRole('button', { name: 'Architecture' }))
    expect(scrollIntoViewMock).toHaveBeenCalled()
    expect(screen.getByText('Ln 3, Col 1')).toBeTruthy()
  })

  it('honors AGENTS.md contracts: standalone scope, unstyled, classNames, labels, ref, rest, and toolbar slots', () => {
    const rootRef = createRef<HTMLDivElement>()
    const { rerender } = render(
      <MarkdownEditor
        ref={rootRef}
        data-testid="md-root"
        defaultValue="# Hello"
        defaultShowOutline
        toolbarStart={<span data-testid="slot-start">Start</span>}
        toolbarEnd={<span data-testid="slot-end">End</span>}
        classNames={{
          root: 'custom-root',
          toolbar: 'custom-toolbar',
          outline: 'custom-outline',
          textarea: 'custom-textarea',
          previewPane: 'custom-preview-pane',
          statusBar: 'custom-statusbar'
        }}
        labels={{
          modeWrite: 'Edit',
          outlineTitle: 'Contents',
          wordCount: (n) => `${n}w`
        }}
      />
    )

    const root = screen.getByTestId('md-root')
    expect(rootRef.current).toBe(root)
    expect(root.getAttribute('data-kumi-scope')).toBe('')
    expect(root.classList.contains('kumi-markdown-editor')).toBe(true)
    expect(root.classList.contains('custom-root')).toBe(true)
    expect(screen.getByTestId('slot-start')).toBeTruthy()
    expect(screen.getByTestId('slot-end')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Edit' })).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'Contents' })).toBeTruthy()
    expect(screen.getByText('1w')).toBeTruthy()

    // Unstyled strips .kumi-* classes and data-kumi-scope while keeping custom classNames and ARIA
    rerender(
      <KumiProvider>
        <MarkdownEditor
          ref={rootRef}
          data-testid="md-root"
          defaultValue="# Hello"
          unstyled
          classNames={{ root: 'headless-root', textarea: 'headless-input' }}
        />
      </KumiProvider>
    )

    const headlessRoot = screen.getByTestId('md-root')
    expect(headlessRoot.hasAttribute('data-kumi-scope')).toBe(false)
    expect(headlessRoot.classList.contains('headless-root')).toBe(true)
    expect(headlessRoot.classList.contains('kumi-markdown-editor')).toBe(false)
    const textarea = getEditorTextarea()
    expect(textarea.classList.contains('headless-input')).toBe(true)
    expect(textarea.classList.contains('kumi-md-textarea')).toBe(false)
  })

  it('hides formatting buttons in preview/readOnly, respects showOutlineToggle, density prop, and defaults spellCheck to true', () => {
    const { rerender } = render(
      <MarkdownEditor defaultValue="# Spec" density="compact" showOutlineToggle={false} />
    )

    const root = screen.getByRole('region', { name: 'Markdown editor' })
    expect(root.getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.queryByRole('button', { name: 'Toggle outline' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Bold (Ctrl+B)' })).toBeTruthy()
    expect(getEditorTextarea().getAttribute('spellcheck')).toBe('true')

    // Preview mode hides formatting buttons while preserving mode switch
    rerender(
      <MarkdownEditor
        defaultValue="# Spec"
        mode="preview"
        showOutlineToggle={false}
        spellCheck={false}
      />
    )
    expect(screen.queryByRole('button', { name: 'Bold (Ctrl+B)' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Preview' })).toBeTruthy()

    // Read-only mode hides formatting buttons even in write mode and honors spellCheck={false}
    rerender(<MarkdownEditor defaultValue="# Spec" mode="write" readOnly spellCheck={false} />)
    expect(screen.queryByRole('button', { name: 'Bold (Ctrl+B)' })).toBeNull()
    expect(getEditorTextarea().getAttribute('spellcheck')).toBe('false')
  })

  it('portals SlashMenu outside overflow-hidden panes, flips above caret near viewport bottom, and dismisses on textarea scroll', () => {
    const originalInnerHeight = window.innerHeight
    const originalInnerWidth = window.innerWidth
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })

    try {
      const { container } = render(
        <div style={{ overflow: 'hidden', height: '200px' }}>
          <MarkdownEditor defaultValue="" defaultMode="write" />
        </div>
      )

      const textarea = getEditorTextarea()
      vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue({
        top: 520,
        left: 720,
        right: 780,
        bottom: 580,
        width: 60,
        height: 60,
        x: 720,
        y: 520,
        toJSON: () => ({})
      })

      fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
      const menu = screen.getByRole('listbox', { name: 'Insert block' })
      const editorPane = container.querySelector('.kumi-md-editor-pane')
      expect(editorPane).not.toBeNull()
      // Portaled outside the overflow:hidden editor pane
      expect(editorPane?.contains(menu)).toBe(false)
      // Flipped above caret because space below (600 - ~566 = 34px) < 280px
      expect(menu.getAttribute('data-placement')).toBe('above')
      expect(menu.style.bottom).not.toBe('')
      expect(Number.parseInt(menu.style.left, 10)).toBeLessThanOrEqual(800 - 264 - 8)

      // Scrolling inside the SlashMenu listbox itself keeps it open
      fireEvent.scroll(menu)
      expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeTruthy()

      // Scrolling the textarea dismisses SlashMenu cleanly
      fireEvent.scroll(textarea)
      expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: originalInnerHeight
      })
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
      vi.restoreAllMocks()
    }
  })

  it('supports custom renderCodeBlock with null fallback and fenced code block Copy button in preview', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    const doc = [
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '```ts',
      'export const answer = 42',
      '```',
      '',
      '```',
      'plain snippet',
      '```'
    ].join('\n')

    render(
      <MarkdownEditor
        defaultValue={doc}
        defaultMode="preview"
        renderCodeBlock={({ code, language }) =>
          language === 'mermaid' ? (
            <div data-testid="custom-mermaid">{`DIAGRAM:${code}`}</div>
          ) : null
        }
      />
    )

    expect(screen.getByTestId('custom-mermaid').textContent).toBe('DIAGRAM:graph TD; A-->B;')

    // Default fenced blocks (both labeled `ts` and unlabeled) expose crisp Copy buttons
    const copyButtons = screen.getAllByRole('button', { name: 'Copy' })
    expect(copyButtons).toHaveLength(2)

    const firstCopyBtn = copyButtons[0]
    if (!firstCopyBtn) throw new Error('Expected copy button for ts code block')
    fireEvent.click(firstCopyBtn)
    expect(writeText).toHaveBeenCalledWith('export const answer = 42')
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    })

    const secondCopyBtn = copyButtons[1]
    if (!secondCopyBtn) throw new Error('Expected copy button for plain code block')
    fireEvent.click(secondCopyBtn)
    expect(writeText).toHaveBeenCalledWith('plain snippet')
  })

  it('never fakes copied state when Clipboard API is missing or writeText rejects', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const doc = '```ts\nconst safe = true\n```'

    try {
      // 1. Missing navigator.clipboard
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined
      })

      const { rerender } = render(<MarkdownEditor defaultValue={doc} defaultMode="preview" />)
      const missingBtn = screen.getByRole('button', { name: 'Copy' })
      fireEvent.click(missingBtn)
      await Promise.resolve()
      await Promise.resolve()
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
      expect(missingBtn.getAttribute('data-copied')).toBeNull()

      // 2. Rejected navigator.clipboard.writeText
      const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText }
      })

      rerender(<MarkdownEditor defaultValue={doc} defaultMode="preview" />)
      const rejectedBtn = screen.getByRole('button', { name: 'Copy' })
      fireEvent.click(rejectedBtn)
      await vi.waitFor(() => {
        expect(writeText).toHaveBeenCalledWith('const safe = true')
      })
      await Promise.resolve()
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
      expect(rejectedBtn.getAttribute('data-copied')).toBeNull()
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard)
      } else {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: undefined
        })
      }
    }
  })

  it('honors standalone/headless contracts and deduped landmark aria-label on OutlinePanel', () => {
    const outlineRef = createRef<HTMLElement>()
    const onSelectHeading = vi.fn()
    const headings = [
      { id: 'overview', level: 1 as const, text: 'Overview', line: 1 },
      { id: 'details', level: 2 as const, text: 'Details', line: 5 },
      { id: 'deep', level: 4 as const, text: 'Ignored H4', line: 9 }
    ]

    const { container, rerender } = render(
      <OutlinePanel
        ref={outlineRef}
        data-testid="standalone-outline"
        headings={headings}
        activeHeadingId="overview"
        onSelectHeading={onSelectHeading}
        classNames={{
          root: 'o-root',
          header: 'o-header',
          title: 'o-title',
          count: 'o-count',
          list: 'o-list',
          row: 'o-row',
          item: 'o-item',
          itemText: 'o-item-text'
        }}
      />
    )

    const root = screen.getByTestId('standalone-outline')
    expect(outlineRef.current).toBe(root)
    expect(root.getAttribute('data-kumi-scope')).toBe('')
    expect(root.classList.contains('kumi-md-outline')).toBe(true)
    expect(root.classList.contains('o-root')).toBe(true)
    expect(screen.getByRole('complementary', { name: 'Outline' })).toBe(root)
    // Single complementary landmark with no duplicated nested <nav aria-label="Outline">
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(container.querySelectorAll('[aria-label="Outline"]')).toHaveLength(1)
    expect(container.querySelector('.o-header')).not.toBeNull()
    expect(container.querySelector('.o-title')?.textContent).toBe('Outline')
    expect(container.querySelector('.o-count')?.textContent).toBe('2')
    expect(container.querySelector('.o-list')).not.toBeNull()
    expect(container.querySelector('.o-row')).not.toBeNull()
    expect(container.querySelector('.o-item-text')?.textContent).toBe('Overview')

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(onSelectHeading).toHaveBeenCalledWith(headings[1])

    // Unstyled strips data-kumi-scope and .kumi-* classes while keeping custom classNames & empty slot
    rerender(
      <OutlinePanel
        ref={outlineRef}
        data-testid="standalone-outline"
        headings={[]}
        onSelectHeading={onSelectHeading}
        unstyled
        classNames={{ root: 'headless-outline', empty: 'headless-empty' }}
      />
    )
    const headlessRoot = screen.getByTestId('standalone-outline')
    expect(headlessRoot.hasAttribute('data-kumi-scope')).toBe(false)
    expect(headlessRoot.classList.contains('kumi-md-outline')).toBe(false)
    expect(headlessRoot.classList.contains('headless-outline')).toBe(true)
    const emptyEl = container.querySelector('.headless-empty')
    expect(emptyEl?.textContent).toBe('No headings yet')
    expect(emptyEl?.classList.contains('kumi-md-outline-empty')).toBe(false)
  })

  it('honors standalone/headless contracts, preserved popupStyle when unstyled, and group headers on SlashMenu', () => {
    const menuRef = createRef<HTMLDivElement>()
    const onActiveIndexChange = vi.fn()
    const onSelect = vi.fn()
    const groupedCommands: readonly MarkdownSlashCommand[] = [
      { id: 'h1', label: 'Heading 1', description: 'Top heading', group: 'Headings' },
      { id: 'h2', label: 'Heading 2', group: 'Headings' },
      { id: 'tbl', label: 'Table', description: 'Grid', group: 'Blocks' },
      { id: 'plain', label: 'Plain Block' }
    ]

    const { rerender } = render(
      <SlashMenu
        open
        ref={menuRef}
        data-testid="standalone-slash"
        commands={groupedCommands}
        activeIndex={1}
        onActiveIndexChange={onActiveIndexChange}
        onSelect={onSelect}
        listboxId="slash-standalone"
        position={{ top: 120, left: 48, maxHeight: 240, placement: 'below' }}
        classNames={{
          root: 's-root',
          group: 's-group',
          groupLabel: 's-group-label',
          item: 's-item',
          text: 's-text',
          label: 's-label',
          description: 's-desc'
        }}
      />
    )

    const menu = screen.getByTestId('standalone-slash')
    expect(menuRef.current).toBe(menu)
    expect(menu.getAttribute('data-kumi-scope')).toBe('')
    expect(menu.classList.contains('kumi-md-slash-menu')).toBe(true)
    expect(menu.classList.contains('s-root')).toBe(true)

    // Group headers rendered with accessible role="group" + aria-labelledby
    const headingsGroup = within(menu).getByRole('group', { name: 'Headings' })
    const blocksGroup = within(menu).getByRole('group', { name: 'Blocks' })
    expect(headingsGroup.classList.contains('kumi-md-slash-group')).toBe(true)
    expect(headingsGroup.classList.contains('s-group')).toBe(true)
    expect(within(headingsGroup).getByText('Headings').classList.contains('s-group-label')).toBe(
      true
    )
    expect(within(blocksGroup).getAllByRole('option')).toHaveLength(1)

    // Flat option indices stay contiguous across grouped & ungrouped sections
    const options = within(menu).getAllByRole('option')
    expect(options.map((opt) => opt.id)).toEqual([
      'slash-standalone-opt-0',
      'slash-standalone-opt-1',
      'slash-standalone-opt-2',
      'slash-standalone-opt-3'
    ])
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')
    const thirdOption = options[2]
    if (!thirdOption) throw new Error('Expected third slash option')
    fireEvent.mouseEnter(thirdOption)
    expect(onActiveIndexChange).toHaveBeenCalledWith(2)
    fireEvent.click(thirdOption)
    expect(onSelect).toHaveBeenCalledWith(groupedCommands[2])

    // Unstyled strips data-kumi-scope and .kumi-* classes while PRESERVING viewport popupStyle
    rerender(
      <SlashMenu
        open
        ref={menuRef}
        data-testid="standalone-slash"
        commands={groupedCommands}
        activeIndex={0}
        onActiveIndexChange={onActiveIndexChange}
        onSelect={onSelect}
        listboxId="slash-standalone"
        position={{ top: 40, bottom: 180, left: 64, maxHeight: 200, placement: 'above' }}
        unstyled
        classNames={{ root: 'headless-slash', group: 'headless-group', groupLabel: 'headless-gl' }}
      />
    )

    const headlessMenu = screen.getByTestId('standalone-slash')
    expect(headlessMenu.hasAttribute('data-kumi-scope')).toBe(false)
    expect(headlessMenu.classList.contains('kumi-md-slash-menu')).toBe(false)
    expect(headlessMenu.classList.contains('headless-slash')).toBe(true)
    expect(headlessMenu.style.position).toBe('fixed')
    expect(headlessMenu.style.bottom).toBe('180px')
    expect(headlessMenu.style.left).toBe('64px')
    expect(headlessMenu.style.maxHeight).toBe('200px')
    expect(within(headlessMenu).getByRole('group', { name: 'Headings' })).toBeTruthy()
  })

  it('implements WAI-ARIA roving tabIndex and ArrowLeft/ArrowRight navigation on mode radiogroup (LTR & RTL)', () => {
    const { rerender } = render(<MarkdownEditor defaultValue="# Doc" defaultMode="split" />)

    const writeRadio = screen.getByRole('radio', { name: 'Write' })
    const splitRadio = screen.getByRole('radio', { name: 'Split' })
    const previewRadio = screen.getByRole('radio', { name: 'Preview' })

    expect(writeRadio.getAttribute('tabindex')).toBe('-1')
    expect(splitRadio.getAttribute('tabindex')).toBe('0')
    expect(previewRadio.getAttribute('tabindex')).toBe('-1')

    splitRadio.focus()
    fireEvent.keyDown(splitRadio, { key: 'ArrowRight' })
    expect(previewRadio.getAttribute('aria-checked')).toBe('true')
    expect(previewRadio.getAttribute('tabindex')).toBe('0')
    expect(splitRadio.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(previewRadio)

    // Wraps from last radio back to first
    fireEvent.keyDown(previewRadio, { key: 'ArrowRight' })
    expect(writeRadio.getAttribute('aria-checked')).toBe('true')
    expect(writeRadio.getAttribute('tabindex')).toBe('0')
    expect(document.activeElement).toBe(writeRadio)

    // ArrowLeft wraps from first radio to last
    fireEvent.keyDown(writeRadio, { key: 'ArrowLeft' })
    expect(previewRadio.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(previewRadio)

    // RTL flips horizontal arrow direction
    rerender(
      <KumiProvider dir="rtl">
        <MarkdownEditor defaultValue="# Doc" defaultMode="split" />
      </KumiProvider>
    )
    const rtlSplit = screen.getByRole('radio', { name: 'Split' })
    const rtlPreview = screen.getByRole('radio', { name: 'Preview' })
    fireEvent.click(rtlSplit)
    rtlSplit.focus()
    fireEvent.keyDown(rtlSplit, { key: 'ArrowLeft' })
    expect(rtlPreview.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(rtlPreview)
  })

  it('switches textarea to WAI-ARIA combobox role while slash autocomplete is active and cleans up on dismiss', () => {
    render(<MarkdownEditor defaultValue="" defaultMode="write" />)

    const textarea = getEditorTextarea()
    expect(textarea.getAttribute('role')).toBeNull()
    expect(textarea.getAttribute('aria-expanded')).toBeNull()
    expect(textarea.getAttribute('aria-controls')).toBeNull()
    expect(textarea.getAttribute('aria-activedescendant')).toBeNull()
    expect(textarea.getAttribute('aria-autocomplete')).toBeNull()

    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    const combobox = screen.getByRole('combobox', { name: 'Markdown source' })
    const listbox = screen.getByRole('listbox', { name: 'Insert block' })
    expect(combobox).toBe(textarea)
    expect(combobox.getAttribute('aria-expanded')).toBe('true')
    expect(combobox.getAttribute('aria-autocomplete')).toBe('list')
    expect(combobox.getAttribute('aria-haspopup')).toBe('listbox')
    expect(combobox.getAttribute('aria-controls')).toBe(listbox.id)
    expect(combobox.getAttribute('aria-activedescendant')).toBe(`${listbox.id}-opt-0`)

    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    expect(combobox.getAttribute('aria-activedescendant')).toBe(`${listbox.id}-opt-1`)

    // Empty search result keeps listbox open without dangling aria-activedescendant
    fireEvent.change(textarea, { target: { value: '/nonexistentblock', selectionStart: 17 } })
    expect(combobox.getAttribute('aria-expanded')).toBe('true')
    expect(combobox.getAttribute('aria-activedescendant')).toBeNull()

    // Dismissing restores plain textbox semantics
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(textarea.getAttribute('role')).toBeNull()
    expect(textarea.getAttribute('aria-expanded')).toBeNull()
    expect(textarea.getAttribute('aria-controls')).toBeNull()
    expect(textarea.getAttribute('aria-activedescendant')).toBeNull()
    expect(textarea.getAttribute('aria-autocomplete')).toBeNull()
  })

  it('propagates RTL direction to root and sets mirror.style.direction during caret measurement', () => {
    render(
      <KumiProvider dir="rtl">
        <MarkdownEditor data-testid="rtl-editor" defaultValue="" defaultMode="write" />
      </KumiProvider>
    )

    const root = screen.getByTestId('rtl-editor')
    expect(root.getAttribute('dir')).toBe('rtl')

    const textarea = getEditorTextarea()
    Object.defineProperty(textarea, 'clientWidth', { configurable: true, value: 420 })

    const observedMirrorDirections: string[] = []
    const origAppendChild = document.body.appendChild.bind(document.body)
    const appendSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation(<T extends Node>(node: T): T => {
        if (node instanceof HTMLDivElement && node.style.left === '-9999px') {
          observedMirrorDirections.push(node.style.direction)
        }
        return origAppendChild(node)
      })

    try {
      fireEvent.change(textarea, { target: { value: 'مرحبا /', selectionStart: 7 } })
      expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeTruthy()
      expect(observedMirrorDirections).toEqual(['rtl'])
    } finally {
      appendSpy.mockRestore()
    }
  })

  it('suppresses slash menu during IME composition and evaluates trigger on compositionEnd', () => {
    render(<MarkdownEditor defaultValue="" defaultMode="write" />)
    const textarea = getEditorTextarea()

    fireEvent.compositionStart(textarea)
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()

    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('/')

    textarea.setSelectionRange(1, 1)
    fireEvent.compositionEnd(textarea)
    expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeTruthy()
  })

  it('disables editing, toolbar, mode switch, shortcuts, and checklist toggles when disabled={true}', () => {
    const onSave = vi.fn()
    const onModeChange = vi.fn()
    const onShowOutlineChange = vi.fn()
    const onValueChange = vi.fn()

    render(
      <MarkdownEditor
        data-testid="disabled-md"
        defaultValue={'# Locked\n- [ ] Task'}
        defaultMode="split"
        disabled
        onSave={onSave}
        onModeChange={onModeChange}
        onShowOutlineChange={onShowOutlineChange}
        onValueChange={onValueChange}
      />
    )

    const root = screen.getByTestId('disabled-md')
    expect(root.hasAttribute('data-disabled')).toBe(true)

    const textarea = getEditorTextarea()
    expect(textarea.disabled).toBe(true)
    fireEvent.keyDown(textarea, { key: 's', ctrlKey: true })
    expect(onSave).not.toHaveBeenCalled()

    const previewRadio = screen.getByRole('radio', { name: 'Preview' })
    expect(previewRadio.hasAttribute('disabled')).toBe(true)
    fireEvent.click(previewRadio)
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Split' }), { key: 'ArrowRight' })
    expect(onModeChange).not.toHaveBeenCalled()

    const outlineToggle = screen.getByRole('button', { name: 'Toggle outline' })
    expect(outlineToggle.hasAttribute('disabled')).toBe(true)
    fireEvent.click(outlineToggle)
    expect(onShowOutlineChange).not.toHaveBeenCalled()

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox.hasAttribute('disabled')).toBe(true)
    fireEvent.click(checkbox)
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('invokes onLinkClick for standard links and autolinks in built-in preview', () => {
    const onLinkClick = vi.fn((_href: string, event: { preventDefault: () => void }) => {
      event.preventDefault()
    })

    render(
      <MarkdownEditor
        defaultValue="Visit [Kumi Docs](https://kumi.dev/docs) or <https://example.com>"
        defaultMode="preview"
        onLinkClick={onLinkClick}
      />
    )

    fireEvent.click(screen.getByRole('link', { name: 'Kumi Docs' }))
    expect(onLinkClick).toHaveBeenCalledWith('https://kumi.dev/docs', expect.anything())

    fireEvent.click(screen.getByRole('link', { name: 'https://example.com' }))
    expect(onLinkClick).toHaveBeenCalledWith('https://example.com', expect.anything())
  })

  it('supports dark theme & compact density inheritance and omits data-kumi-density when unstyled', () => {
    const { rerender } = render(
      <KumiProvider data-testid="dark-provider" data-theme="dark" density="compact">
        <MarkdownEditor data-testid="themed-md" defaultValue="# Dark Mode" />
      </KumiProvider>
    )

    expect(screen.getByTestId('dark-provider').getAttribute('data-theme')).toBe('dark')
    const root = screen.getByTestId('themed-md')
    expect(root.getAttribute('data-kumi-scope')).toBe('')
    expect(root.getAttribute('data-kumi-density')).toBe('compact')

    rerender(
      <KumiProvider data-theme="dark" density="compact">
        <MarkdownEditor
          data-testid="themed-md"
          defaultValue="# Dark Mode"
          density="compact"
          unstyled
        />
      </KumiProvider>
    )

    const headlessRoot = screen.getByTestId('themed-md')
    expect(headlessRoot.hasAttribute('data-kumi-scope')).toBe(false)
    expect(headlessRoot.hasAttribute('data-kumi-density')).toBe(false)
  })

  it('respects prefers-reduced-motion when jumping to outline headings', () => {
    const origMatchMedia = window.matchMedia
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView
    const scrollIntoViewMock = vi.fn()
    let reduceMotion = true

    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)' ? reduceMotion : false,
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
      render(
        <MarkdownEditor
          defaultValue={'# Intro\n\n## Details'}
          defaultMode="split"
          defaultShowOutline
        />
      )

      const outline = screen.getByRole('complementary', { name: 'Outline' })
      fireEvent.click(within(outline).getByRole('button', { name: 'Details' }))
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({
        behavior: 'auto',
        block: 'start'
      })

      reduceMotion = false
      fireEvent.click(within(outline).getByRole('button', { name: 'Intro' }))
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({
        behavior: 'smooth',
        block: 'start'
      })
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: origMatchMedia
      })
    }
  })

  it('localizes formatting snippet placeholders and built-in SlashMenu command labels/descriptions via labels prop', () => {
    render(
      <MarkdownEditor
        defaultValue=""
        defaultMode="write"
        labels={{
          boldPlaceholder: '粗体',
          italicPlaceholder: '斜体',
          strikethroughPlaceholder: '删除线',
          inlineCodePlaceholder: '代码',
          linkPlaceholder: '链接文字',
          tableSnippet: '| 列1 | 列2 |\n| --- | --- |\n| 值1 | 值2 |',
          slashCalloutLabel: '提示块',
          slashCalloutDescription: '插入高亮提示',
          slashTableLabel: '表格',
          slashTableSnippet: '| 标题 | 内容 |\n| --- | --- |\n| {{cursor}} |  |'
        }}
      />
    )

    const textarea = getEditorTextarea()

    fireEvent.click(screen.getByRole('button', { name: 'Bold (Ctrl+B)' }))
    expect(textarea.value).toBe('**粗体**')

    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Italic (Ctrl+I)' }))
    expect(textarea.value).toBe('*斜体*')

    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Strikethrough' }))
    expect(textarea.value).toBe('~~删除线~~')

    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Inline code' }))
    expect(textarea.value).toBe('`代码`')

    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Insert link (Ctrl+K)' }))
    expect(textarea.value).toBe('[链接文字](https://)')

    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Insert table' }))
    expect(textarea.value).toContain('| 列1 | 列2 |\n| --- | --- |\n| 值1 | 值2 |')

    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    const menu = screen.getByRole('listbox', { name: 'Insert block' })
    expect(within(menu).getByText('提示块')).toBeTruthy()
    expect(within(menu).getByText('插入高亮提示')).toBeTruthy()

    fireEvent.click(within(menu).getByRole('option', { name: /表格/i }))
    expect(textarea.value).toBe('| 标题 | 内容 |\n| --- | --- |\n|  |  |')
  })

  it('handles case-insensitive HTTP/HTTPS/mailto links and autolinks with safe external attributes', () => {
    render(
      <MarkdownEditor
        defaultValue={
          'Visit [Upper](HTTPS://example.com/docs), [Http](HTTP://example.com/a), <HTTPS://example.org/auto>, and <MAILTO:team@example.com>.'
        }
        defaultMode="preview"
      />
    )

    const upperLink = screen.getByRole('link', { name: 'Upper' })
    expect(upperLink.getAttribute('href')).toBe('HTTPS://example.com/docs')
    expect(upperLink.getAttribute('target')).toBe('_blank')
    expect(upperLink.getAttribute('rel')).toBe('noopener noreferrer')

    const httpLink = screen.getByRole('link', { name: 'Http' })
    expect(httpLink.getAttribute('target')).toBe('_blank')
    expect(httpLink.getAttribute('rel')).toBe('noopener noreferrer')

    const autoLink = screen.getByRole('link', { name: 'HTTPS://example.org/auto' })
    expect(autoLink.getAttribute('href')).toBe('HTTPS://example.org/auto')
    expect(autoLink.getAttribute('target')).toBe('_blank')
    expect(autoLink.getAttribute('rel')).toBe('noopener noreferrer')

    const mailLink = screen.getByRole('link', { name: 'team@example.com' })
    expect(mailLink.getAttribute('href')).toBe('MAILTO:team@example.com')
    expect(mailLink.getAttribute('target')).toBeNull()
  })

  it('supports WCAG 2.1.2 Escape -> Tab one-shot exit and Ctrl+M Tab-Focus toggle without trapping keyboard users', () => {
    render(<MarkdownEditor defaultValue="hello" defaultMode="write" data-testid="md-tab-escape" />)
    const root = screen.getByTestId('md-tab-escape')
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
    const normalTab = dispatchKey({ key: 'Tab' })
    expect(normalTab.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('  hello')

    // Escape when slash menu is closed arms one-shot Tab focus escape
    fireEvent.keyDown(textarea, { key: 'Escape' })
    const escapedTab = dispatchKey({ key: 'Tab' })
    expect(escapedTab.defaultPrevented).toBe(false)
    expect(textarea.value).toBe('  hello')

    // Following Tab resumes indentation automatically
    textarea.setSelectionRange(0, 0)
    const resumedTab = dispatchKey({ key: 'Tab' })
    expect(resumedTab.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('    hello')

    // Escape -> Shift -> Shift+Tab moves focus backwards without preventing default
    fireEvent.keyDown(textarea, { key: 'Escape' })
    fireEvent.keyDown(textarea, { key: 'Shift', shiftKey: true })
    const escapedShiftTab = dispatchKey({ key: 'Tab', shiftKey: true })
    expect(escapedShiftTab.defaultPrevented).toBe(false)
    expect(textarea.value).toBe('    hello')

    // Arrow key clears the Escape arm
    fireEvent.keyDown(textarea, { key: 'Escape' })
    fireEvent.keyDown(textarea, { key: 'ArrowLeft' })
    expect(dispatchKey({ key: 'Tab' }).defaultPrevented).toBe(true)

    // Escape when slash menu is open closes the slash menu WITHOUT arming Tab escape
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeTruthy()
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).toBeNull()
    expect(dispatchKey({ key: 'Tab' }).defaultPrevented).toBe(true)

    // Ctrl+M toggles persistent Tab-Focus mode
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(false)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(false)
    fireEvent.keyDown(textarea, { key: 'm', ctrlKey: true })
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(true)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(true)
    expect(dispatchKey({ key: 'Tab' }).defaultPrevented).toBe(false)
    expect(dispatchKey({ key: 'Tab', shiftKey: true }).defaultPrevented).toBe(false)

    // Ctrl+M toggles back off and restores indentation
    fireEvent.keyDown(textarea, { key: 'm', ctrlKey: true })
    expect(root.hasAttribute('data-tab-focus-mode')).toBe(false)
    expect(textarea.hasAttribute('data-tab-focus-mode')).toBe(false)
    expect(dispatchKey({ key: 'Tab' }).defaultPrevented).toBe(true)
  })

  it('guards onSave on Cmd/Ctrl+S when readOnly is true', () => {
    const onSave = vi.fn()
    render(<MarkdownEditor defaultValue="# Locked" defaultMode="write" readOnly onSave={onSave} />)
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

  it('renders SlashMenu options as non-button <div role="option" tabIndex={-1}> elements while keeping click and hover selection intact', () => {
    render(<MarkdownEditor defaultValue="" defaultMode="write" />)
    const textarea = getEditorTextarea()

    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    const listbox = screen.getByRole('listbox', { name: 'Insert block' })
    const options = within(listbox).getAllByRole('option')
    expect(options.length).toBeGreaterThan(0)
    for (const option of options) {
      expect(option.tagName).toBe('DIV')
      expect(option.getAttribute('tabindex')).toBe('-1')
    }
    expect(listbox.querySelectorAll('button[role="option"]')).toHaveLength(0)

    const secondOption = options[1]
    if (!secondOption) throw new Error('Expected at least two slash options')
    fireEvent.mouseEnter(secondOption)
    expect(secondOption.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(secondOption)
    expect(textarea.value).toBe('## ')
  })

  it('lazily creates and reuses a single cached caret mirror only when slash menu opens, and removes it on unmount', () => {
    const { unmount } = render(<MarkdownEditor defaultValue="" defaultMode="write" />)
    const textarea = getEditorTextarea()
    Object.defineProperty(textarea, 'clientWidth', { configurable: true, value: 420 })

    let mirrorAppends = 0
    const origAppendChild = document.body.appendChild.bind(document.body)
    const appendSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation(<T extends Node>(node: T): T => {
        if (node instanceof HTMLDivElement && node.style.left === '-9999px') {
          mirrorAppends += 1
        }
        return origAppendChild(node)
      })

    try {
      // Regular typing never creates or appends a mirror element
      fireEvent.change(textarea, { target: { value: 'hello world', selectionStart: 11 } })
      expect(mirrorAppends).toBe(0)

      // Opening slash menu creates and appends the cached mirror exactly once
      fireEvent.change(textarea, { target: { value: 'hello /', selectionStart: 7 } })
      expect(mirrorAppends).toBe(1)

      // Typing filter characters reuses position without creating/appending another mirror
      fireEvent.change(textarea, { target: { value: 'hello /ca', selectionStart: 9 } })
      fireEvent.change(textarea, { target: { value: 'hello /cal', selectionStart: 10 } })
      expect(mirrorAppends).toBe(1)

      // Dismissing and reopening at a new position reuses the same cached mirror node
      fireEvent.keyDown(textarea, { key: 'Escape' })
      fireEvent.change(textarea, { target: { value: 'hello world /', selectionStart: 13 } })
      expect(mirrorAppends).toBe(1)

      // Unmounting removes the cached mirror from document.body cleanly
      unmount()
      const leftoverMirrors = Array.from(document.body.querySelectorAll('div')).filter(
        (el) => el.style.left === '-9999px'
      )
      expect(leftoverMirrors).toHaveLength(0)
    } finally {
      appendSpy.mockRestore()
    }
  })

  it('exposes complete kebab-case data-slot attributes across MarkdownEditor, OutlinePanel, and SlashMenu', () => {
    const { container } = render(
      <MarkdownEditor
        defaultValue={'# Heading\n\nParagraph text'}
        defaultMode="split"
        defaultShowOutline
      />
    )

    for (const slot of [
      'root',
      'toolbar',
      'toolbar-actions',
      'mode-switch',
      'body',
      'outline',
      'editor-pane',
      'textarea',
      'preview-pane',
      'preview-content',
      'status-bar'
    ]) {
      expect(
        container.querySelector(`[data-slot="${slot}"]`),
        `missing slot ${slot}`
      ).not.toBeNull()
    }

    const textarea = getEditorTextarea()
    fireEvent.change(textarea, { target: { value: '# Heading\n/', selectionStart: 11 } })
    expect(document.querySelector('[data-slot="slash-menu"]')).not.toBeNull()
  })

  it('renders cleanly during SSR renderToString without DOM access errors', () => {
    const html = renderToString(
      <MarkdownEditor
        defaultValue={'# Overview\n\n- [x] Ready\n- [ ] Next'}
        defaultMode="split"
        defaultShowOutline
        density="compact"
      />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-density="compact"')
    expect(html).toContain('data-slot="outline"')
    expect(html).toContain('data-slot="preview-content"')
    expect(html).toContain('Overview')
  })
})
