// Interactive showcase demos for CodeEditor, MarkdownEditor, and PropertyInspector (playground-only).
import { CodeEditor, type CodeEditorDiagnostic } from '@jeryfan/kumi/code-editor'
import {
  PropertyInspector,
  type InspectorSection,
  type InspectorValues
} from '@jeryfan/kumi/inspector'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { RotateCcw } from 'lucide-react'
import { useState, type ReactNode } from 'react'

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

const CODE_LANG_OPTIONS: readonly {
  readonly id: 'typescript' | 'json' | 'css'
  readonly label: string
}[] = [
  { id: 'typescript', label: 'TypeScript' },
  { id: 'json', label: 'JSON' },
  { id: 'css', label: 'CSS' }
]

/* ============================================================================
 * 1. CodeEditor
 * ========================================================================== */

const CODE_SAMPLES: Readonly<Record<'typescript' | 'json' | 'css', string>> = {
  typescript: `import { KumiProvider, type KumiDensity } from '@jeryfan/kumi'
import { getThemePresetVariables, type KumiThemePresetId } from '@jeryfan/kumi/themes'
import { CommandPalette, type CommandItem, type CommandPaletteScope } from '@jeryfan/kumi/command-palette'
import { useMemo, useState, type ReactNode } from 'react'

export interface WorkspaceShellProps {
  readonly preset?: KumiThemePresetId
  readonly theme?: 'light' | 'dark'
  readonly density?: KumiDensity
  readonly children: ReactNode
}

const SCOPES: readonly CommandPaletteScope[] = [
  { id: 'all', label: 'All' },
  { id: 'commands', label: 'Commands' },
  { id: 'files', label: 'Files' }
]

export function WorkspaceShell({
  preset = 'warm-paper',
  theme = 'light',
  density = 'default',
  children
}: WorkspaceShellProps): ReactNode {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const themeVars = useMemo(() => getThemePresetVariables(preset, theme), [preset, theme])

  const items: readonly CommandItem[] = [
    { id: 'new-flow', label: 'Create Workflow', scope: 'commands', shortcut: '⌘N' },
    { id: 'tokens', label: 'src/tokens.css', scope: 'files' }
  ]

  return (
    <KumiProvider theme={theme} density={density} style={themeVars}>
      {children}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={items}
        scopes={SCOPES}
      />
    </KumiProvider>
  )
}
`,
  json: `{
  "name": "@jeryfan/kumi",
  "version": "0.1.0",
  "type": "module",
  "sideEffects": ["**/*.css"],
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./styles.css": "./dist/styles.css",
    "./tailwind.css": "./dist/tailwind.css",
    "./themes": { "types": "./dist/themes/index.d.ts", "import": "./dist/themes/index.js" },
    "./canvas": { "types": "./dist/components/canvas/index.d.ts", "import": "./dist/components/canvas/index.js" },
    "./workflow": { "types": "./dist/components/workflow/index.d.ts", "import": "./dist/components/workflow/index.js" },
    "./annotator": { "types": "./dist/components/annotator/index.d.ts", "import": "./dist/components/annotator/index.js" },
    "./command-palette": { "types": "./dist/components/command-palette/index.d.ts", "import": "./dist/components/command-palette/index.js" }
  }
}
`,
  css: `@layer theme.kumi {
  :root {
    --kumi-bg: #f8f7f5;
    --kumi-surface: #ffffff;
    --kumi-surface-subtle: #f3f1ed;
    --kumi-border: #e5e1d8;
    --kumi-ring: #5b6b82;
    --kumi-radius-md: 7px;
    --kumi-radius-lg: 10px;
  }

  [data-theme='dark'] {
    --kumi-bg: #111110;
    --kumi-surface: #181816;
    --kumi-surface-subtle: #20201d;
    --kumi-border: #2c2b27;
    --kumi-ring: #8fa3be;
  }
}
`
}

const TS_DIAGNOSTICS: readonly CodeEditorDiagnostic[] = [
  {
    line: 2,
    severity: 'info',
    source: 'kumi',
    message: 'getThemePresetVariables is server-safe and zero-runtime in React Server Components.'
  },
  {
    line: 28,
    severity: 'warning',
    source: 'react-hooks',
    message: 'Memoize items array with useMemo to avoid rebuilding fuzzy index on every render.'
  },
  {
    line: 35,
    severity: 'error',
    source: 'ts(2322)',
    message: 'Provide onSelect handler on CommandItem or handle command execution in onSelectItem.'
  }
]

export function CodeEditorDemo(): ReactNode {
  const [lang, setLang] = useState<'typescript' | 'json' | 'css'>('typescript')
  const [codeByLang, setCodeByLang] = useState<Record<string, string>>({ ...CODE_SAMPLES })

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <CodeEditor
        value={codeByLang[lang] ?? ''}
        onValueChange={(next) => setCodeByLang((prev) => ({ ...prev, [lang]: next }))}
        language={lang}
        diagnostics={lang === 'typescript' ? TS_DIAGNOSTICS : []}
        toolbarStart={
          <div
            role="tablist"
            aria-label="Sample language"
            className="inline-flex items-center rounded-md border border-kumi-border/50 bg-kumi-surface-subtle/80 p-0.5"
          >
            {CODE_LANG_OPTIONS.map((opt) => {
              const active = lang === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setLang(opt.id)}
                  className={`h-5.5 rounded-[4px] px-2 text-[11px] font-medium transition-all ${SOFT_FOCUS} ${
                    active
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        }
        className="h-full border-0 rounded-none"
      />
    </div>
  )
}

/* ============================================================================
 * 2. MarkdownEditor
 * ========================================================================== */

const INITIAL_MARKDOWN = `# Component Craft Checklist

Type \`/\` on a new line to open the built-in block command menu.

## Quality Gates
- [x] Zero \`!important\` and zero global resets
- [x] All 25 modules work without \`<KumiProvider>\`
- [x] \`verify:pack\` passes across Node16 / NodeNext / Bundler

## Example
\`\`\`tsx
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
\`\`\`
`

export function MarkdownEditorDemo(): ReactNode {
  const [markdown, setMarkdown] = useState(INITIAL_MARKDOWN)

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface">
      <MarkdownEditor
        value={markdown}
        onValueChange={setMarkdown}
        defaultMode="split"
        renderPreview={(source) => (
          <MarkdownViewer
            source={{ kind: 'text', text: source }}
            toolbar={false}
            className="border-0"
          />
        )}
        className="h-full border-0 rounded-none"
      />
    </div>
  )
}

/* ============================================================================
 * 3. PropertyInspector
 * ========================================================================== */

const INSPECTOR_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'general',
    title: 'Component Surface',
    fields: [
      { key: 'title', label: 'Title', kind: 'text', defaultValue: 'Release Spec' },
      {
        key: 'variant',
        label: 'Variant',
        kind: 'select',
        defaultValue: 'chrome',
        options: [
          { value: 'chrome', label: 'Chrome' },
          { value: 'underline', label: 'Underline' },
          { value: 'pill', label: 'Pill' }
        ]
      },
      {
        key: 'maxTokens',
        label: 'Max Tokens',
        kind: 'number',
        defaultValue: 2048,
        min: 128,
        max: 32768,
        unit: 'tokens',
        scrub: true
      },
      {
        key: 'opacity',
        label: 'Opacity',
        kind: 'slider',
        defaultValue: 0.92,
        min: 0,
        max: 1,
        step: 0.02
      },
      {
        key: 'accent',
        label: 'Accent',
        kind: 'color',
        defaultValue: '#5b6b82',
        swatches: ['#262522', '#5b6b82', '#0d9488', '#d97706']
      },
      { key: 'resizable', label: 'Resizable', kind: 'boolean', defaultValue: true }
    ]
  },
  {
    id: 'advanced',
    title: 'Custom & Metadata',
    fields: [
      {
        key: 'alignment',
        label: 'Alignment',
        kind: 'custom',
        defaultValue: 'center',
        description: 'Custom host-rendered segmented picker using InspectorCustomFieldContext.',
        render: ({ labelId, value, onChange, onFocus, onBlur, disabled, readOnly }) => {
          const current = typeof value === 'string' ? value : 'center'
          const options = ['start', 'center', 'end'] as const
          return (
            <div
              role="radiogroup"
              aria-labelledby={labelId}
              className="grid grid-cols-3 gap-1 rounded-md border border-kumi-border bg-kumi-surface-subtle p-0.5"
            >
              {options.map((opt) => {
                const active = current === opt
                return (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled || readOnly}
                    onFocus={onFocus}
                    onBlur={onBlur}
                    onClick={() => onChange(opt)}
                    className={`h-6 rounded-[5px] text-[11px] font-medium capitalize transition-colors ${SOFT_FOCUS} ${
                      active
                        ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {opt}
                  </button>
                )
              })}
            </div>
          )
        }
      },
      {
        key: 'snippet',
        label: 'Config JSON',
        kind: 'code',
        rows: 3,
        defaultValue: '{\n  "cache": "stale-while-revalidate"\n}'
      },
      { key: 'tags', label: 'Tags', kind: 'tags', defaultValue: ['react-19', 'esm', 'base-ui'] },
      {
        key: 'headers',
        label: 'Headers',
        kind: 'kv',
        defaultValue: [{ key: 'Accept', value: 'application/json' }]
      }
    ]
  }
]

const INITIAL_INSPECTOR_VALUES: InspectorValues = {
  title: 'Release Spec',
  variant: 'chrome',
  maxTokens: 2048,
  opacity: 0.92,
  accent: '#5b6b82',
  resizable: true,
  alignment: 'center',
  snippet: '{\n  "cache": "stale-while-revalidate"\n}',
  tags: ['react-19', 'esm', 'base-ui'],
  headers: [{ key: 'Accept', value: 'application/json' }]
}

export function PropertyInspectorDemo(): ReactNode {
  const [values, setValues] = useState<InspectorValues>(INITIAL_INSPECTOR_VALUES)

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-1 overflow-hidden bg-kumi-bg lg:grid-cols-[minmax(320px,390px)_1fr]">
      <div className="min-h-0 overflow-hidden border-b border-kumi-border/75 bg-kumi-surface lg:border-e lg:border-b-0">
        <PropertyInspector
          sections={INSPECTOR_SECTIONS}
          values={values}
          onValuesChange={(next) => setValues(next)}
          searchable
          className="h-full border-0 rounded-none"
        />
      </div>

      <div className="flex min-h-0 flex-col overflow-hidden bg-kumi-bg">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-kumi-border/65 bg-kumi-surface/60 px-4">
          <span className="text-[11px] font-medium tracking-wider text-kumi-fg-muted uppercase">
            Live Values
          </span>
          <button
            type="button"
            onClick={() => setValues(INITIAL_INSPECTOR_VALUES)}
            title="Reset inspector values"
            aria-label="Reset inspector values"
            className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`}
          >
            <RotateCcw size={11.5} aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-relaxed text-kumi-fg/90">
          {JSON.stringify(values, null, 2)}
        </pre>
      </div>
    </div>
  )
}
