// Public TypeScript contracts and default English labels for @jeryfan/kumi/markdown-editor (L2 editors component).
import type { HTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type MarkdownEditorMode = 'write' | 'split' | 'preview'

export interface MarkdownEditorCodeBlockContext {
  readonly code: string
  readonly language: string
}

export interface MarkdownHeadingItem {
  /** Deterministic slug matching the rendered heading element's `id`. */
  readonly id: string
  readonly level: 1 | 2 | 3 | 4 | 5 | 6
  readonly text: string
  /** 1-based source line number where the heading appears. */
  readonly line: number
}

export interface MarkdownStats {
  readonly words: number
  readonly chars: number
  readonly lines: number
  readonly readingTimeMinutes: number
}

export interface MarkdownSlashCommand {
  readonly id: string
  readonly label: string
  readonly description?: string
  readonly keywords?: readonly string[]
  readonly icon?: ReactNode
  readonly group?: string
  /**
   * Markdown snippet inserted at the slash trigger position.
   * Supports an optional `{{cursor}}` token to control post-insert caret placement.
   */
  readonly insertText?: string
  /**
   * Optional custom handler executed when the command is selected.
   * Return a Markdown snippet (supporting `{{cursor}}`) to insert, or `void` when handled externally.
   */
  readonly onSelect?: () => string | void
}

export type MarkdownEditorSlot =
  | 'root'
  | 'toolbar'
  | 'toolbarActions'
  | 'modeSwitch'
  | 'body'
  | 'outline'
  | 'editorPane'
  | 'textarea'
  | 'previewPane'
  | 'previewContent'
  | 'slashMenu'
  | 'statusBar'

export interface MarkdownEditorLabels {
  readonly editorRegion: string
  readonly toolbarLabel: string
  readonly editorInputLabel: string
  readonly previewRegionLabel: string
  readonly modeGroupLabel: string
  readonly modeWrite: string
  readonly modeSplit: string
  readonly modePreview: string
  readonly toggleOutline: string
  readonly outlineTitle: string
  readonly outlineEmpty: string
  readonly placeholder: string
  readonly emptyPreview: string
  readonly copyCode: string
  readonly copiedCode: string
  readonly heading1: string
  readonly heading2: string
  readonly heading3: string
  readonly bold: string
  readonly italic: string
  readonly strikethrough: string
  readonly inlineCode: string
  readonly codeBlock: string
  readonly blockquote: string
  readonly bulletList: string
  readonly orderedList: string
  readonly checklist: string
  readonly link: string
  readonly table: string
  readonly divider: string
  readonly slashMenuLabel: string
  readonly slashMenuEmpty: string
  readonly slashHint: string
  readonly boldPlaceholder: string
  readonly italicPlaceholder: string
  readonly strikethroughPlaceholder: string
  readonly inlineCodePlaceholder: string
  readonly linkPlaceholder: string
  readonly tableSnippet: string
  readonly slashHeading1Label: string
  readonly slashHeading1Description: string
  readonly slashHeading2Label: string
  readonly slashHeading2Description: string
  readonly slashHeading3Label: string
  readonly slashHeading3Description: string
  readonly slashChecklistLabel: string
  readonly slashChecklistDescription: string
  readonly slashCalloutLabel: string
  readonly slashCalloutDescription: string
  readonly slashCodeBlockLabel: string
  readonly slashCodeBlockDescription: string
  readonly slashTableLabel: string
  readonly slashTableDescription: string
  readonly slashTableSnippet: string
  readonly slashBulletListLabel: string
  readonly slashBulletListDescription: string
  readonly slashOrderedListLabel: string
  readonly slashOrderedListDescription: string
  readonly slashQuoteLabel: string
  readonly slashQuoteDescription: string
  readonly slashDividerLabel: string
  readonly slashDividerDescription: string
  readonly toggleTask: (text: string, checked: boolean) => string
  readonly calloutNote: string
  readonly calloutTip: string
  readonly calloutImportant: string
  readonly calloutWarning: string
  readonly calloutCaution: string
  readonly wordCount: (words: number) => string
  readonly charCount: (chars: number) => string
  readonly readingTime: (minutes: number) => string
  readonly cursorPosition: (line: number, column: number) => string
}

export const DEFAULT_MARKDOWN_EDITOR_LABELS: MarkdownEditorLabels = {
  editorRegion: 'Markdown editor',
  toolbarLabel: 'Markdown formatting toolbar',
  editorInputLabel: 'Markdown source',
  previewRegionLabel: 'Markdown preview',
  modeGroupLabel: 'Editor view mode',
  modeWrite: 'Write',
  modeSplit: 'Split',
  modePreview: 'Preview',
  toggleOutline: 'Toggle outline',
  outlineTitle: 'Outline',
  outlineEmpty: 'No headings yet',
  placeholder: 'Write in Markdown, or type / for blocks…',
  emptyPreview: 'Nothing to preview yet.',
  copyCode: 'Copy',
  copiedCode: 'Copied',
  heading1: 'Heading 1',
  heading2: 'Heading 2',
  heading3: 'Heading 3',
  bold: 'Bold (Ctrl+B)',
  italic: 'Italic (Ctrl+I)',
  strikethrough: 'Strikethrough',
  inlineCode: 'Inline code',
  codeBlock: 'Code block',
  blockquote: 'Quote',
  bulletList: 'Bullet list',
  orderedList: 'Ordered list',
  checklist: 'Checklist',
  link: 'Insert link (Ctrl+K)',
  table: 'Insert table',
  divider: 'Horizontal divider',
  slashMenuLabel: 'Insert block',
  slashMenuEmpty: 'No matching blocks',
  slashHint: 'Type / for blocks',
  boldPlaceholder: 'bold text',
  italicPlaceholder: 'italic text',
  strikethroughPlaceholder: 'strikethrough',
  inlineCodePlaceholder: 'code',
  linkPlaceholder: 'link text',
  tableSnippet: '| Column 1 | Column 2 |\n| --- | --- |\n| Cell 1 | Cell 2 |',
  slashHeading1Label: 'Heading 1',
  slashHeading1Description: 'Large section title',
  slashHeading2Label: 'Heading 2',
  slashHeading2Description: 'Medium section heading',
  slashHeading3Label: 'Heading 3',
  slashHeading3Description: 'Compact subsection heading',
  slashChecklistLabel: 'Checklist',
  slashChecklistDescription: 'Track tasks with interactive checkboxes',
  slashCalloutLabel: 'Callout',
  slashCalloutDescription: 'Highlight a note, tip, or warning',
  slashCodeBlockLabel: 'Code Block',
  slashCodeBlockDescription: 'Fenced syntax code snippet',
  slashTableLabel: 'Table',
  slashTableDescription: 'Insert a two-column GFM table',
  slashTableSnippet: '| Column 1 | Column 2 |\n| --- | --- |\n| {{cursor}} |  |',
  slashBulletListLabel: 'Bullet List',
  slashBulletListDescription: 'Create an unordered list',
  slashOrderedListLabel: 'Numbered List',
  slashOrderedListDescription: 'Create an ordered list',
  slashQuoteLabel: 'Quote',
  slashQuoteDescription: 'Capture a quotation block',
  slashDividerLabel: 'Divider',
  slashDividerDescription: 'Insert a horizontal separator',
  toggleTask: (text, checked) =>
    checked ? `Mark "${text || 'task'}" incomplete` : `Mark "${text || 'task'}" complete`,
  calloutNote: 'Note',
  calloutTip: 'Tip',
  calloutImportant: 'Important',
  calloutWarning: 'Warning',
  calloutCaution: 'Caution',
  wordCount: (words) => (words === 1 ? '1 word' : `${words} words`),
  charCount: (chars) => (chars === 1 ? '1 char' : `${chars} chars`),
  readingTime: (minutes) => (minutes <= 0 ? '0 min read' : `${minutes} min read`),
  cursorPosition: (line, column) => `Ln ${line}, Col ${column}`
}

export type MarkdownSlashCommandLabels = Pick<
  MarkdownEditorLabels,
  | 'slashHeading1Label'
  | 'slashHeading1Description'
  | 'slashHeading2Label'
  | 'slashHeading2Description'
  | 'slashHeading3Label'
  | 'slashHeading3Description'
  | 'slashChecklistLabel'
  | 'slashChecklistDescription'
  | 'slashCalloutLabel'
  | 'slashCalloutDescription'
  | 'slashCodeBlockLabel'
  | 'slashCodeBlockDescription'
  | 'slashTableLabel'
  | 'slashTableDescription'
  | 'slashTableSnippet'
  | 'slashBulletListLabel'
  | 'slashBulletListDescription'
  | 'slashOrderedListLabel'
  | 'slashOrderedListDescription'
  | 'slashQuoteLabel'
  | 'slashQuoteDescription'
  | 'slashDividerLabel'
  | 'slashDividerDescription'
>

export type MarkdownRendererLabels = Pick<
  MarkdownEditorLabels,
  | 'toggleTask'
  | 'calloutNote'
  | 'calloutTip'
  | 'calloutImportant'
  | 'calloutWarning'
  | 'calloutCaution'
  | 'emptyPreview'
  | 'copyCode'
  | 'copiedCode'
>

export interface MarkdownRenderOptions {
  /** Optional syntax highlighter returning HTML for fenced code blocks (sanitized safely into React nodes). */
  readonly highlightCode?: (code: string, lang: string) => string
  /** Optional custom React renderer for fenced code blocks (e.g. rendering `mermaid` diagrams). Return `null`/`undefined` to fall back to the default code block. */
  readonly renderCodeBlock?: (ctx: MarkdownEditorCodeBlockContext) => ReactNode
  /** Invoked when a task-list checkbox is toggled in the preview. Receives 0-based line index. */
  readonly onToggleTask?: (lineIndex: number, checked: boolean) => void
  /** Disables interactive task checkbox toggling when true. */
  readonly readOnly?: boolean
  /** Strips default `.kumi-*` classes from rendered nodes when true. */
  readonly unstyled?: boolean
  /** Optional custom click handler for safe links rendered in preview. */
  readonly onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void
  /** Optional label overrides for rendered callouts, task aria-labels, code copy actions, and empty preview state. */
  readonly labels?: Partial<MarkdownRendererLabels>
}

export interface MarkdownEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue' | 'spellCheck'
> {
  /** Controlled Markdown source content. */
  readonly value?: string
  /** Initial Markdown source content for uncontrolled mode. */
  readonly defaultValue?: string
  /** Called whenever the Markdown source changes. */
  readonly onValueChange?: (value: string) => void
  /** Controlled view mode (`'write' | 'split' | 'preview'`). */
  readonly mode?: MarkdownEditorMode
  /** Initial view mode for uncontrolled mode. Defaults to `'split'`. */
  readonly defaultMode?: MarkdownEditorMode
  /** Called when the view mode changes. */
  readonly onModeChange?: (mode: MarkdownEditorMode) => void
  /** Controlled visibility of the collapsible TOC outline sidebar. */
  readonly showOutline?: boolean
  /** Initial TOC outline sidebar visibility for uncontrolled mode. Defaults to `false`. */
  readonly defaultShowOutline?: boolean
  /** Called when the TOC outline sidebar visibility toggles. */
  readonly onShowOutlineChange?: (show: boolean) => void
  /** Show or hide the toolbar toggle button for the built-in outline sidebar. Defaults to `true`. */
  readonly showOutlineToggle?: boolean
  /** Show or hide the formatting & mode toolbar. Defaults to `true`. */
  readonly toolbar?: boolean
  /** Show or hide the bottom document statistics bar. Defaults to `true`. */
  readonly statusBar?: boolean
  /** Synchronize scroll positions between editor and preview in split mode. Defaults to `true`. */
  readonly syncScroll?: boolean
  /** Placeholder text shown when the editor is empty. */
  readonly placeholder?: string
  /** Prevents edits while still allowing browsing, copying, and outline navigation. */
  readonly readOnly?: boolean
  /** Disables all interactive editor controls. */
  readonly disabled?: boolean
  /** Enables native browser spell checking in the Markdown textarea. Defaults to `true`. */
  readonly spellCheck?: boolean
  /** Optional density override (defaults to `<KumiProvider>` density). */
  readonly density?: KumiDensity
  /** Called when the user presses `Cmd/Ctrl+S` inside the editor. */
  readonly onSave?: (value: string) => void
  /**
   * Optional custom preview renderer (for example, host injecting `@jeryfan/kumi/markdown` + Mermaid).
   * When omitted, uses the built-in zero-peer XSS-safe GFM renderer with interactive checklist toggling.
   */
  readonly renderPreview?: (markdown: string) => ReactNode
  /** Optional custom React renderer for fenced code blocks inside the built-in preview (return `null`/`undefined` to fall back). */
  readonly renderCodeBlock?: (ctx: MarkdownEditorCodeBlockContext) => ReactNode
  /** Optional syntax highlighter passed to the built-in GFM renderer for fenced code blocks. */
  readonly highlightCode?: (code: string, lang: string) => string
  /** Additional `/` slash block commands merged with built-in commands (matching `id` overrides built-in). */
  readonly slashCommands?: readonly MarkdownSlashCommand[]
  /** Enables or disables the `/` slash block command menu. Defaults to `true`. */
  readonly enableSlashMenu?: boolean
  /** Optional slot rendered at the start of the toolbar. */
  readonly toolbarStart?: ReactNode
  /** Optional slot rendered at the end of the toolbar. */
  readonly toolbarEnd?: ReactNode
  /** Optional click handler for links inside the built-in preview renderer. */
  readonly onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void
  /** Partial label overrides for localization. */
  readonly labels?: Partial<MarkdownEditorLabels>
  /** Strip default `.kumi-*` classes while preserving semantics, ARIA, and keyboard behavior. */
  readonly unstyled?: boolean
  /** Per-slot custom class overrides. */
  readonly classNames?: Partial<Record<MarkdownEditorSlot, string>>
  /** Forwarded ref to the root container element. */
  readonly ref?: Ref<HTMLDivElement>
}
