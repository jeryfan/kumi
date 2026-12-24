// Unit tests for @jeryfan/kumi/code-editor syntax tokenizer and HTML highlighter.
import { describe, expect, it } from 'vitest'
import {
  getCodeLanguageLabel,
  highlightCodeToHtml,
  normalizeCodeLanguage,
  tokenizeCode,
  type CodeLanguage,
  type CodeToken
} from './index.js'

function reconstructText(lines: readonly (readonly CodeToken[])[]): string {
  return lines.map((line) => line.map((token) => token.value).join('')).join('\n')
}

function flattenTokens(lines: readonly (readonly CodeToken[])[]): readonly CodeToken[] {
  return lines.flatMap((line) => line)
}

describe('normalizeCodeLanguage & getCodeLanguageLabel', () => {
  it('normalizes aliases and falls back unknown languages to plain', () => {
    expect(normalizeCodeLanguage('ts')).toBe('typescript')
    expect(normalizeCodeLanguage('TSX')).toBe('tsx')
    expect(normalizeCodeLanguage('js')).toBe('javascript')
    expect(normalizeCodeLanguage('py')).toBe('python')
    expect(normalizeCodeLanguage('yml')).toBe('yaml')
    expect(normalizeCodeLanguage('md')).toBe('markdown')
    expect(normalizeCodeLanguage('sh')).toBe('bash')
    expect(normalizeCodeLanguage('unknown-lang')).toBe('plain')
    expect(normalizeCodeLanguage(undefined)).toBe('plain')
  })

  it('returns concise display labels for languages and aliases', () => {
    expect(getCodeLanguageLabel('ts')).toBe('TypeScript')
    expect(getCodeLanguageLabel('tsx')).toBe('TSX')
    expect(getCodeLanguageLabel('py')).toBe('Python')
    expect(getCodeLanguageLabel('sh')).toBe('Shell')
    expect(getCodeLanguageLabel('bash')).toBe('Bash')
    expect(getCodeLanguageLabel('xml')).toBe('XML')
    expect(getCodeLanguageLabel('plain')).toBe('Plain Text')
  })
})

describe('tokenizeCode', () => {
  const LANGUAGE_SAMPLES: ReadonlyArray<readonly [CodeLanguage, string]> = [
    [
      'typescript',
      [
        'import type { User } from "./user.js"',
        '@sealed',
        'interface Account { readonly id: number; name: string }',
        '/* multi-line',
        '   block comment */',
        'const pattern = /foo\\/bar/gi',
        'const ratio = 100 / 4 / 2',
        'const msg = `Hello ${user.getName()}\nLine 2`',
        'export const active: boolean = true // inline'
      ].join('\n')
    ],
    [
      'tsx',
      [
        'export function Badge({ label }: Props) {',
        '  return <button data-id="1" className={`pill ${label}`}>Click</button>',
        '}'
      ].join('\n')
    ],
    ['javascript', 'const fn = (x) => x ?? null; console.log(0xff, 1_000n)'],
    ['jsx', 'const el = <><Card title="Hi" /></>'],
    [
      'json',
      '{\n  "name": "@jeryfan/kumi",\n  "count": -42.5,\n  "enabled": true,\n  "empty": null\n}'
    ],
    ['html', '<!DOCTYPE html>\n<!-- multi\nline -->\n<div class="box" data-x=\'1\'>&amp;</div>'],
    ['xml', '<?xml version="1.0"?>\n<note to="team"><body /></note>'],
    [
      'css',
      '@layer components.kumi {\n  /* comment */\n  .card { color: var(--kumi-fg); padding: 12px 1.5rem; background: #fff; }\n}'
    ],
    [
      'python',
      [
        '# compute greeting',
        '@dataclass',
        'def greet(self, name: str) -> bool:',
        '    doc = """line one',
        'line two"""',
        '    return f"hi {name}" is not None and True'
      ].join('\n')
    ],
    [
      'sql',
      [
        '-- Fetch active users',
        "SELECT id, COUNT(*) FROM users WHERE status = 'it''s ok' AND id = $1 LIMIT 10;"
      ].join('\n')
    ],
    [
      'yaml',
      [
        '---',
        '# config',
        'name: kumi',
        'retries: 3',
        'enabled: true',
        'items:',
        '  - &base "alpha"',
        '  - *base'
      ].join('\n')
    ],
    [
      'markdown',
      [
        '# Heading One',
        '- [x] **Done** with `code` and [link](https://example.com)',
        '```ts',
        'const x = 1',
        '```'
      ].join('\n')
    ],
    [
      'bash',
      [
        '#!/usr/bin/env bash',
        'NAME="world"',
        'if true; then echo --verbose "Hello $NAME ${USER}" && git status; fi'
      ].join('\n')
    ],
    ['plain', 'plain text line 1\n\nplain text line 3']
  ]

  it('reconstructs source text losslessly for every supported language', () => {
    for (const [language, sample] of LANGUAGE_SAMPLES) {
      const tokenized = tokenizeCode(sample, language)
      expect(tokenized.length).toBe(sample.split('\n').length)
      expect(reconstructText(tokenized)).toBe(sample)
    }
  })

  it('handles empty strings, CRLF normalization, and trailing newlines cleanly', () => {
    expect(tokenizeCode('', 'ts')).toEqual([[]])
    expect(tokenizeCode('const a = 1\r\nconst b = 2\r\n', 'ts')).toHaveLength(3)
    expect(reconstructText(tokenizeCode('a\r\nb\r\n', 'plain'))).toBe('a\nb\n')
  })

  it('distinguishes TypeScript keywords, types, functions, properties, regexes, and division', () => {
    const code = [
      'const re = /abc\\//gi',
      'const avg = total / count / 2',
      'interface Box { size: number }',
      'user.save(true)'
    ].join('\n')
    const lines = tokenizeCode(code, 'ts')

    expect(lines[0]).toContainEqual({ type: 'keyword', value: 'const' })
    expect(lines[0]).toContainEqual({ type: 'regex', value: '/abc\\//gi' })

    // Division must NOT be tokenized as a regex literal
    expect(lines[1]?.some((t) => t.type === 'regex')).toBe(false)
    expect(lines[1]?.filter((t) => t.type === 'operator' && t.value === '/')).toHaveLength(2)

    expect(lines[2]).toContainEqual({ type: 'keyword', value: 'interface' })
    expect(lines[2]).toContainEqual({ type: 'type', value: 'Box' })
    expect(lines[2]).toContainEqual({ type: 'type', value: 'number' })

    expect(lines[3]).toContainEqual({ type: 'function', value: 'save' })
    expect(lines[3]).toContainEqual({ type: 'boolean', value: 'true' })
  })

  it('tokenizes multi-line JS template literals with nested interpolation', () => {
    const code = 'const s = `first\n${count + 1}\nlast`'
    const lines = tokenizeCode(code, 'js')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContainEqual({ type: 'string', value: '`first' })
    expect(lines[1]).toContainEqual({ type: 'punctuation', value: '${' })
    expect(lines[1]).toContainEqual({ type: 'number', value: '1' })
    expect(lines[1]).toContainEqual({ type: 'punctuation', value: '}' })
    expect(lines[2]).toContainEqual({ type: 'string', value: 'last`' })
  })

  it('tokenizes TSX tags, attributes, and template expressions inside attributes', () => {
    const code = 'return <Card className={`item ${id}`} disabled>Hi</Card>'
    const tokens = flattenTokens(tokenizeCode(code, 'tsx'))
    expect(tokens).toContainEqual({ type: 'tag', value: 'Card' })
    expect(tokens).toContainEqual({ type: 'attribute', value: 'className' })
    expect(tokens).toContainEqual({ type: 'attribute', value: 'disabled' })
    expect(tokens).toContainEqual({ type: 'string', value: '`item ' })
  })

  it('distinguishes JSON property keys from string values', () => {
    const tokens = flattenTokens(tokenizeCode('{"key": "value", "ok": false, "n": 3.14}', 'json'))
    expect(tokens).toContainEqual({ type: 'property', value: '"key"' })
    expect(tokens).toContainEqual({ type: 'string', value: '"value"' })
    expect(tokens).toContainEqual({ type: 'boolean', value: 'false' })
    expect(tokens).toContainEqual({ type: 'number', value: '3.14' })
  })

  it('tokenizes HTML, CSS, Python, SQL, YAML, Markdown, and Bash semantics accurately', () => {
    const htmlTokens = flattenTokens(tokenizeCode('<a href="/home">Go</a>', 'html'))
    expect(htmlTokens).toContainEqual({ type: 'tag', value: 'a' })
    expect(htmlTokens).toContainEqual({ type: 'attribute', value: 'href' })
    expect(htmlTokens).toContainEqual({ type: 'string', value: '"/home"' })

    const cssTokens = flattenTokens(
      tokenizeCode('.btn { color: var(--kumi-fg); margin: 8px; }', 'css')
    )
    expect(cssTokens).toContainEqual({ type: 'type', value: '.btn' })
    expect(cssTokens).toContainEqual({ type: 'property', value: 'color' })
    expect(cssTokens).toContainEqual({ type: 'function', value: 'var' })
    expect(cssTokens).toContainEqual({ type: 'variable', value: '--kumi-fg' })
    expect(cssTokens).toContainEqual({ type: 'number', value: '8px' })

    const pyTokens = flattenTokens(tokenizeCode('def run(self):\n  return None', 'py'))
    expect(pyTokens).toContainEqual({ type: 'keyword', value: 'def' })
    expect(pyTokens).toContainEqual({ type: 'function', value: 'run' })
    expect(pyTokens).toContainEqual({ type: 'variable', value: 'self' })
    expect(pyTokens).toContainEqual({ type: 'boolean', value: 'None' })

    const sqlTokens = flattenTokens(
      tokenizeCode('select count(id) from jobs where ok = true', 'sql')
    )
    expect(sqlTokens).toContainEqual({ type: 'keyword', value: 'select' })
    expect(sqlTokens).toContainEqual({ type: 'function', value: 'count' })
    expect(sqlTokens).toContainEqual({ type: 'boolean', value: 'true' })

    const yamlTokens = flattenTokens(tokenizeCode('port: 8080\nactive: true', 'yml'))
    expect(yamlTokens).toContainEqual({ type: 'property', value: 'port' })
    expect(yamlTokens).toContainEqual({ type: 'number', value: '8080' })
    expect(yamlTokens).toContainEqual({ type: 'boolean', value: 'true' })

    const mdLines = tokenizeCode('# Title\n```json\n{"a": 1}\n```', 'md')
    expect(mdLines[0]).toEqual([{ type: 'heading', value: '# Title' }])
    expect(mdLines[2]).toContainEqual({ type: 'property', value: '"a"' })
    expect(mdLines[2]).toContainEqual({ type: 'number', value: '1' })

    const shTokens = flattenTokens(
      tokenizeCode('export PATH="$HOME/bin"\ngit status --short', 'sh')
    )
    expect(shTokens).toContainEqual({ type: 'keyword', value: 'export' })
    expect(shTokens).toContainEqual({ type: 'variable', value: '$HOME' })
    expect(shTokens).toContainEqual({ type: 'function', value: 'git' })
    expect(shTokens).toContainEqual({ type: 'attribute', value: '--short' })
  })

  it('runs in linear time without backtracking on adversarial large inputs', () => {
    const adversarial = `${'a'.repeat(5000)} / ${'"unclosed'.repeat(200)}\n/* ${'x'.repeat(5000)}`
    const start = performance.now()
    const lines = tokenizeCode(adversarial, 'typescript')
    const elapsed = performance.now() - start
    expect(reconstructText(lines)).toBe(adversarial)
    expect(elapsed).toBeLessThan(200)
  })
})

describe('highlightCodeToHtml', () => {
  it('escapes HTML entities safely across all languages and prevents XSS injection', () => {
    const payload = '<script>alert("xss" & \'1\')</script>'
    for (const lang of ['html', 'typescript', 'plain'] as const) {
      const html = highlightCodeToHtml(payload, lang)
      expect(html).not.toContain('<script>')
      expect(html).not.toContain('</script>')
      expect(html).toContain('&lt;')
      expect(html).toContain('&gt;')
      expect(html).toContain('&quot;')
      expect(html).toContain('&#39;')
      expect(html).toContain('&amp;')
    }
  })

  it('closes every span on the same line and is directly assignable to (code, lang) => string', () => {
    const highlighter: (code: string, lang: string) => string = highlightCodeToHtml
    const html = highlighter('/* line 1\nline 2 */\nconst x = 42', 'ts')
    const lines = html.split('\n')
    expect(lines).toHaveLength(3)
    for (const line of lines) {
      const opens = (line.match(/<span /g) ?? []).length
      const closes = (line.match(/<\/span>/g) ?? []).length
      expect(opens).toBe(closes)
    }
    expect(lines[2]).toContain('<span class="kumi-code-tok-keyword">const</span>')
    expect(lines[2]).toContain('<span class="kumi-code-tok-number">42</span>')
  })

  it('highlights underscore, float, and hex numeric literals cleanly across languages', () => {
    const tsHtml = highlightCodeToHtml(
      'const tier = { events: 100_000, rate: 4.5, mask: 0xff }',
      'ts'
    )
    expect(tsHtml).toContain('<span class="kumi-code-tok-number">100_000</span>')
    expect(tsHtml).toContain('<span class="kumi-code-tok-number">4.5</span>')
    expect(tsHtml).toContain('<span class="kumi-code-tok-number">0xff</span>')

    const yamlTokens = flattenTokens(
      tokenizeCode('events: 100_000\nrate: 4.5\nmask: 0xff\nmode: 0o755', 'yaml')
    )
    expect(yamlTokens).toContainEqual({ type: 'number', value: '100_000' })
    expect(yamlTokens).toContainEqual({ type: 'number', value: '4.5' })
    expect(yamlTokens).toContainEqual({ type: 'number', value: '0xff' })
    expect(yamlTokens).toContainEqual({ type: 'number', value: '0o755' })

    const sqlTokens = flattenTokens(tokenizeCode('SELECT .5, 4.5, 100_000, 0xff', 'sql'))
    expect(sqlTokens).toContainEqual({ type: 'number', value: '.5' })
    expect(sqlTokens).toContainEqual({ type: 'number', value: '4.5' })
    expect(sqlTokens).toContainEqual({ type: 'number', value: '100_000' })
    expect(sqlTokens).toContainEqual({ type: 'number', value: '0xff' })

    const bashTokens = flattenTokens(tokenizeCode('COUNT=100_000; sleep 4.5; echo $((0xff))', 'sh'))
    expect(bashTokens).toContainEqual({ type: 'number', value: '100_000' })
    expect(bashTokens).toContainEqual({ type: 'number', value: '4.5' })
    expect(bashTokens).toContainEqual({ type: 'number', value: '0xff' })
  })
})
