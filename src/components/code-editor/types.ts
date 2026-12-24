// Public TypeScript contracts for @jeryfan/kumi/code-editor (L2 editors component — zero optional peers).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type CodeLanguage =
  | 'typescript'
  | 'ts'
  | 'tsx'
  | 'javascript'
  | 'js'
  | 'jsx'
  | 'json'
  | 'html'
  | 'xml'
  | 'css'
  | 'python'
  | 'py'
  | 'sql'
  | 'yaml'
  | 'yml'
  | 'markdown'
  | 'md'
  | 'bash'
  | 'sh'
  | 'plain'

export type CodeTokenType =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'operator'
  | 'punctuation'
  | 'function'
  | 'type'
  | 'variable'
  | 'property'
  | 'tag'
  | 'attribute'
  | 'boolean'
  | 'regex'
  | 'heading'

export interface CodeToken {
  readonly type: CodeTokenType
  readonly value: string
}

export type CodeEditorDiagnosticSeverity = 'error' | 'warning' | 'info'

export interface CodeEditorDiagnostic {
  /** 1-based line number where the diagnostic occurs. */
  readonly line: number
  /** Optional 1-based starting column. */
  readonly column?: number
  /** Optional 1-based ending line (defaults to `line`). */
  readonly endLine?: number
  /** Optional 1-based ending column (exclusive). */
  readonly endColumn?: number
  readonly severity: CodeEditorDiagnosticSeverity
  readonly message: string
  /** Optional source or rule code displayed next to the diagnostic (e.g. "JSON", "TS2322"). */
  readonly source?: string
}

export type CodeEditorSlot =
  | 'root'
  | 'toolbar'
  | 'body'
  | 'gutter'
  | 'editor'
  | 'textarea'
  | 'highlight'
  | 'findBar'
  | 'diagnosticBanner'
  | 'statusBar'

export interface CodeEditorLabels {
  readonly editorRegionLabel: string
  readonly editorInputLabel: string
  readonly toolbarLabel: string
  readonly statusBarLabel: string
  readonly copyCode: string
  readonly copiedCode: string
  readonly formatCode: string
  readonly wordWrap: string
  readonly findAndReplace: string
  readonly readOnlyBadge: string
  readonly findPlaceholder: string
  readonly replacePlaceholder: string
  readonly toggleReplace: string
  readonly matchCase: string
  readonly useRegex: string
  readonly invalidRegex: string
  readonly previousMatch: string
  readonly nextMatch: string
  readonly replace: string
  readonly replaceAll: string
  readonly closeFind: string
  readonly matchCount: (current: number, total: number) => string
  readonly noMatches: string
  readonly lineColumn: (line: number, column: number) => string
  readonly selectionCount: (chars: number, lines: number) => string
  readonly spaces: (tabSize: number) => string
  readonly errorsCount: (count: number) => string
  readonly warningsCount: (count: number) => string
  readonly infosCount: (count: number) => string
  readonly diagnosticSummary: (
    line: number,
    severity: CodeEditorDiagnosticSeverity,
    message: string
  ) => string
  readonly diagnosticLocation: (line: number, column?: number, endLine?: number) => string
}

export const DEFAULT_CODE_EDITOR_LABELS: CodeEditorLabels = {
  editorRegionLabel: 'Code editor',
  editorInputLabel: 'Code source',
  toolbarLabel: 'Code editor actions',
  statusBarLabel: 'Code editor status',
  copyCode: 'Copy',
  copiedCode: 'Copied',
  formatCode: 'Format',
  wordWrap: 'Word wrap',
  findAndReplace: 'Find & Replace',
  readOnlyBadge: 'Read-only',
  findPlaceholder: 'Find…',
  replacePlaceholder: 'Replace…',
  toggleReplace: 'Toggle replace',
  matchCase: 'Match case',
  useRegex: 'Use regular expression',
  invalidRegex: 'Invalid regex',
  previousMatch: 'Previous match',
  nextMatch: 'Next match',
  replace: 'Replace',
  replaceAll: 'Replace all',
  closeFind: 'Close find bar',
  matchCount: (current, total) => `${current} / ${total}`,
  noMatches: 'No results',
  lineColumn: (line, column) => `Ln ${line}, Col ${column}`,
  selectionCount: (chars, lines) =>
    lines > 1 ? `(${chars} selected, ${lines} lines)` : `(${chars} selected)`,
  spaces: (tabSize) => `Spaces: ${tabSize}`,
  errorsCount: (count) => (count === 1 ? '1 error' : `${count} errors`),
  warningsCount: (count) => (count === 1 ? '1 warning' : `${count} warnings`),
  infosCount: (count) => (count === 1 ? '1 info' : `${count} infos`),
  diagnosticSummary: (line, severity, message) => `Line ${line} (${severity}): ${message}`,
  diagnosticLocation: (line, column, endLine) => {
    if (endLine !== undefined && endLine > line) {
      return column !== undefined ? `Ln ${line}:${column}–${endLine}` : `Ln ${line}–${endLine}`
    }
    return column !== undefined ? `Ln ${line}:${column}` : `Ln ${line}`
  }
}

export interface CodeEditorHandle {
  /** Focuses the underlying code textarea. */
  readonly focus: () => void
  /**
   * Moves focus and selection to the 1-based `line` and optional 1-based `column` / character `length`,
   * scrolling both vertically (wrap-aware) and horizontally so the target range is visible.
   */
  readonly revealRange: (line: number, column?: number, length?: number) => void
}

export interface CodeEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  /** Controlled code value. */
  readonly value?: string
  /** Initial uncontrolled code value. Defaults to `''`. */
  readonly defaultValue?: string
  /** Called whenever the code changes. */
  readonly onValueChange?: (value: string) => void
  /** Syntax highlighting language. Defaults to `'plain'`. */
  readonly language?: CodeLanguage
  /** Controlled word-wrap state. */
  readonly wordWrap?: boolean
  /** Initial uncontrolled word-wrap state. Defaults to `false`. */
  readonly defaultWordWrap?: boolean
  /** Called when word wrap toggles. */
  readonly onWordWrapChange?: (wordWrap: boolean) => void
  /** Show line-number gutter. Defaults to `true`. */
  readonly lineNumbers?: boolean
  /** Spaces inserted/removed by Tab and Shift+Tab. Defaults to `2`. */
  readonly tabSize?: number
  /** Prevent editing while keeping selection, copy, and find active. Defaults to `false`. */
  readonly readOnly?: boolean
  /** Disable all editing and interactive controls. Defaults to `false`. */
  readonly disabled?: boolean
  /** Placeholder displayed when editor content is empty. */
  readonly placeholder?: string
  /** Line-level diagnostics rendered in the gutter, squiggles, and status bar. */
  readonly diagnostics?: readonly CodeEditorDiagnostic[]
  /** Show compact top toolbar. Defaults to `true`. */
  readonly toolbar?: boolean
  /** Optional custom content at the start of the toolbar. */
  readonly toolbarStart?: ReactNode
  /** Optional custom content at the end of the toolbar. */
  readonly toolbarEnd?: ReactNode
  /** Show compact bottom status bar. Defaults to `true`. */
  readonly statusBar?: boolean
  /** Minimum height of the editable viewport (px number or CSS length). */
  readonly minHeight?: number | string
  /** Maximum height of the editable viewport (px number or CSS length). */
  readonly maxHeight?: number | string
  /** Called on Cmd/Ctrl+S after preventing the browser save dialog. */
  readonly onSave?: (value: string) => void
  /** Optional code formatter; renders a Format button when provided. Returning a string applies it automatically. */
  readonly onFormat?: (value: string) => string | void | Promise<string | void>
  /** Optional error callback invoked when `onFormat` throws synchronously or rejects asynchronously. */
  readonly onFormatError?: (error: unknown) => void
  /** Called when the caret moves to a new 1-based line or column. */
  readonly onCursorChange?: (position: { readonly line: number; readonly column: number }) => void
  /** Accessible label for the editable textarea (overrides `labels.editorInputLabel`). */
  readonly ariaLabel?: string
  /** Optional `id` forwarded to the editable textarea for `<label htmlFor>` association. */
  readonly textareaId?: string
  /** Optional density override (defaults to `<KumiProvider>` density). */
  readonly density?: KumiDensity
  /** Strip default `.kumi-*` styling while retaining structure, ARIA, and keyboard ergonomics. */
  readonly unstyled?: boolean
  /** Per-slot class overrides. */
  readonly classNames?: Partial<Record<CodeEditorSlot, string>>
  /** Partial label and ARIA text overrides for host i18n. */
  readonly labels?: Partial<CodeEditorLabels>
  /** Optional imperative handle ref exposing `focus()` and `revealRange(line, column?, length?)`. */
  readonly editorRef?: Ref<CodeEditorHandle>
  /** Ref forwarded to the root `<div>`. */
  readonly ref?: Ref<HTMLDivElement>
}
