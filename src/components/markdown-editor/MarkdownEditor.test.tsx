// Unit and interaction tests for @jeryfan/kumi/markdown-editor (parser, renderer, toolbar, slash menu, outline, checklists, and contracts).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  computeMarkdownStats,
  extractMarkdownHeadings,
  MarkdownEditor,
  renderMarkdownBlocks,
  sanitizeMarkdownUrl,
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

    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>', 'image')).toBeUndefined()
    expect(
      sanitizeMarkdownUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+', 'image')
    ).toBeUndefined()
    expect(sanitizeMarkdownUrl('javascript:alert(1)', 'image')).toBeUndefined()
    expect(sanitizeMarkdownUrl('https://cdn.kumi.dev/hero.png', 'image')).toBe(
      'https://cdn.kumi.dev/hero.png'
    )
  })

  it('renders GFM blocks, GitHub callouts, tables, safe links/images, and sanitized highlightCode HTML', () => {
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
            '<span class="tok-kw" onclick="alert(1)" style="color: var(--kumi-info); background: url(javascript:alert(1))">const</span><script>alert(1)</script> x = 1<img src="x" onerror="alert(1)" />'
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

    // Sanitized highlightCode check: script/img/onclick/url() stripped, safe span class & color preserved
    expect(container.querySelector('script')).toBeNull()
    const kwSpan = container.querySelector('code span.tok-kw')
    expect(kwSpan).not.toBeNull()
    expect(kwSpan?.textContent).toBe('const')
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
})
