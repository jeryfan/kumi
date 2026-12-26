// Interactive showcase demos for CodeEditor, MarkdownEditor, and PropertyInspector (playground-only).
import { CodeEditor, type CodeEditorDiagnostic, type CodeLanguage } from '@jeryfan/kumi/code-editor'
import {
  PropertyInspector,
  type InspectorSection,
  type InspectorValues
} from '@jeryfan/kumi/inspector'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { Terminal } from 'lucide-react'
import { useState, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 2. CodeEditor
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
    "./element-picker": { "types": "./dist/components/element-picker/index.d.ts", "import": "./dist/components/element-picker/index.js" },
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
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        {(['typescript', 'json', 'css'] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setLang(next)}
            className={lang === next ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            <Terminal size={12} />
            <span>{next}</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <CodeEditor
          value={codeByLang[lang] ?? ''}
          onValueChange={(next) => setCodeByLang((prev) => ({ ...prev, [lang]: next }))}
          language={lang as CodeLanguage}
          diagnostics={lang === 'typescript' ? TS_DIAGNOSTICS : []}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. MarkdownEditor
 * ========================================================================== */

const INITIAL_MARKDOWN = `# Component Craft Checklist

Type \`/\` on a new line to open the built-in block command menu.

## Quality Gates
- [x] Zero \`!important\` and zero global resets
- [x] All 27 modules work without \`<KumiProvider>\`
- [x] \`verify:pack\` passes across Node16 / NodeNext / Bundler

## Example
\`\`\`tsx
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
\`\`\`
`

export function MarkdownEditorDemo(): ReactNode {
  const [markdown, setMarkdown] = useState(INITIAL_MARKDOWN)

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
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
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. PropertyInspector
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
    title: 'Variables & Metadata',
    fields: [
      {
        key: 'inputVar',
        label: 'Upstream Variable',
        kind: 'variable',
        defaultValue: 'start.query',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
      },
      {
        key: 'prompt',
        label: 'Template',
        kind: 'template',
        defaultValue: 'Inspect {{start.query}} with {{llm.text}}',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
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
  inputVar: 'start.query',
  prompt: 'Inspect {{start.query}} with {{llm.text}}',
  tags: ['react-19', 'esm', 'base-ui'],
  headers: [{ key: 'Accept', value: 'application/json' }]
}

export function PropertyInspectorDemo(): ReactNode {
  const [values, setValues] = useState<InspectorValues>(INITIAL_INSPECTOR_VALUES)

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
      <div className="min-h-0 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <PropertyInspector
          sections={INSPECTOR_SECTIONS}
          values={values}
          onChange={(next) => setValues(next)}
          searchable
          className="h-full border-0"
        />
      </div>

      <div className="flex min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
        <div className="mb-2 text-xs font-semibold text-kumi-fg">Live Inspector Values</div>
        <pre className="min-h-0 flex-1 overflow-auto rounded-kumi-md border border-kumi-border bg-kumi-bg/65 p-3 font-mono text-xs text-kumi-fg">
          {JSON.stringify(values, null, 2)}
        </pre>
      </div>
    </div>
  )
}
