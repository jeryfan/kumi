// Pure TypeScript zero-dependency linear-time syntax tokenizer and HTML highlighter (Server-Safe, no DOM globals).
import type { CodeLanguage, CodeToken, CodeTokenType } from './types.js'

type CanonicalLanguage =
  | 'typescript'
  | 'tsx'
  | 'javascript'
  | 'jsx'
  | 'json'
  | 'html'
  | 'css'
  | 'python'
  | 'sql'
  | 'yaml'
  | 'markdown'
  | 'bash'
  | 'plain'

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  typescript: 'TypeScript',
  ts: 'TypeScript',
  tsx: 'TSX',
  javascript: 'JavaScript',
  js: 'JavaScript',
  jsx: 'JSX',
  json: 'JSON',
  html: 'HTML',
  xml: 'XML',
  css: 'CSS',
  python: 'Python',
  py: 'Python',
  sql: 'SQL',
  yaml: 'YAML',
  yml: 'YAML',
  markdown: 'Markdown',
  md: 'Markdown',
  bash: 'Bash',
  sh: 'Shell',
  plain: 'Plain Text'
}

export function normalizeCodeLanguage(language?: CodeLanguage | (string & {})): CodeLanguage {
  const raw = (language ?? 'plain').trim().toLowerCase()
  switch (raw) {
    case 'typescript':
    case 'ts':
    case 'mts':
    case 'cts':
      return 'typescript'
    case 'tsx':
      return 'tsx'
    case 'javascript':
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript'
    case 'jsx':
      return 'jsx'
    case 'json':
    case 'jsonc':
      return 'json'
    case 'html':
    case 'htm':
      return 'html'
    case 'xml':
    case 'svg':
      return 'xml'
    case 'css':
    case 'scss':
      return 'css'
    case 'python':
    case 'py':
      return 'python'
    case 'sql':
      return 'sql'
    case 'yaml':
    case 'yml':
      return 'yaml'
    case 'markdown':
    case 'md':
      return 'markdown'
    case 'bash':
    case 'sh':
    case 'shell':
    case 'zsh':
      return 'bash'
    default:
      return 'plain'
  }
}

export function getCodeLanguageLabel(language?: CodeLanguage | (string & {})): string {
  const raw = (language ?? 'plain').trim().toLowerCase()
  if (raw in LANGUAGE_LABELS) {
    return LANGUAGE_LABELS[raw]
  }
  const normalized = normalizeCodeLanguage(raw)
  return LANGUAGE_LABELS[normalized] ?? 'Plain Text'
}

export function tokenizeCode(
  code: string,
  language: CodeLanguage | (string & {}) = 'plain'
): readonly (readonly CodeToken[])[] {
  const normalized = code.replace(/\r\n?/g, '\n')
  const canonical = toCanonicalLanguage(language)
  if (canonical === 'plain') {
    return tokenizePlain(normalized)
  }

  switch (canonical) {
    case 'typescript':
      return tokenizeJsLike(normalized, true, false)
    case 'tsx':
      return tokenizeJsLike(normalized, true, true)
    case 'javascript':
      return tokenizeJsLike(normalized, false, false)
    case 'jsx':
      return tokenizeJsLike(normalized, false, true)
    case 'json':
      return tokenizeJson(normalized)
    case 'html':
      return tokenizeHtml(normalized)
    case 'css':
      return tokenizeCss(normalized)
    case 'python':
      return tokenizePython(normalized)
    case 'sql':
      return tokenizeSql(normalized)
    case 'yaml':
      return tokenizeYaml(normalized)
    case 'markdown':
      return tokenizeMarkdown(normalized, true)
    case 'bash':
      return tokenizeBash(normalized)
  }
}

export function highlightCodeToHtml(
  code: string,
  language: CodeLanguage | (string & {}) = 'plain'
): string {
  const lines = tokenizeCode(code, language)
  return lines
    .map((tokens) =>
      tokens
        .map((token) => {
          const escaped = escapeHtml(token.value)
          if (token.type === 'plain') {
            return escaped
          }
          return `<span class="kumi-code-tok-${token.type}">${escaped}</span>`
        })
        .join('')
    )
    .join('\n')
}

function toCanonicalLanguage(language?: string): CanonicalLanguage {
  const normalized = normalizeCodeLanguage(language)
  if (normalized === 'xml') return 'html'
  if (normalized === 'ts') return 'typescript'
  if (normalized === 'js') return 'javascript'
  if (normalized === 'py') return 'python'
  if (normalized === 'yml') return 'yaml'
  if (normalized === 'md') return 'markdown'
  if (normalized === 'sh') return 'bash'
  return normalized
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

interface LineBuilder {
  readonly lines: CodeToken[][]
  push: (type: CodeTokenType, value: string) => void
  pushMultiline: (type: CodeTokenType, value: string) => void
  newline: () => void
}

function createLineBuilder(): LineBuilder {
  const lines: CodeToken[][] = [[]]

  const pushSingle = (type: CodeTokenType, value: string): void => {
    if (value.length === 0) return
    const currentLine = lines[lines.length - 1]
    if (!currentLine) return
    const last = currentLine[currentLine.length - 1]
    if (last && last.type === type) {
      currentLine[currentLine.length - 1] = { type, value: last.value + value }
    } else {
      currentLine.push({ type, value })
    }
  }

  return {
    lines,
    push: pushSingle,
    pushMultiline(type: CodeTokenType, value: string): void {
      if (!value.includes('\n')) {
        pushSingle(type, value)
        return
      }
      const parts = value.split('\n')
      for (let i = 0; i < parts.length; i += 1) {
        if (i > 0) {
          lines.push([])
        }
        const part = parts[i]
        if (part && part.length > 0) {
          pushSingle(type, part)
        }
      }
    },
    newline(): void {
      lines.push([])
    }
  }
}

function tokenizePlain(code: string): readonly (readonly CodeToken[])[] {
  return code.split('\n').map((line) => (line.length > 0 ? [{ type: 'plain', value: line }] : []))
}

function isDigit(ch: string): boolean {
  const c = ch.charCodeAt(0)
  return c >= 48 && c <= 57
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0)
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
}

function isAlpha(ch: string): boolean {
  const c = ch.charCodeAt(0)
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
}

function isIdentStart(ch: string): boolean {
  return isAlpha(ch) || ch === '_' || ch === '$'
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch)
}

function isAsciiSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v'
}

function peekNextNonSpaceChar(code: string, start: number): string {
  let i = start
  while (i < code.length && isAsciiSpace(code[i] ?? '')) {
    i += 1
  }
  return code[i] ?? ''
}

function isPascalTypeName(word: string): boolean {
  if (word.length < 2) return false
  const first = word.charCodeAt(0)
  if (first < 65 || first > 90) return false
  for (let i = 1; i < word.length; i += 1) {
    const c = word.charCodeAt(i)
    if (c >= 97 && c <= 122) {
      return true
    }
  }
  return false
}

const JS_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'export',
  'extends',
  'finally',
  'for',
  'from',
  'function',
  'get',
  'if',
  'import',
  'in',
  'instanceof',
  'let',
  'new',
  'of',
  'return',
  'set',
  'static',
  'switch',
  'throw',
  'try',
  'typeof',
  'using',
  'var',
  'void',
  'while',
  'with',
  'yield'
])

const TS_EXTRA_KEYWORDS = new Set([
  'abstract',
  'as',
  'asserts',
  'declare',
  'enum',
  'implements',
  'infer',
  'interface',
  'is',
  'keyof',
  'module',
  'namespace',
  'override',
  'private',
  'protected',
  'public',
  'readonly',
  'satisfies',
  'type'
])

const TS_BUILTIN_TYPES = new Set([
  'any',
  'bigint',
  'boolean',
  'never',
  'number',
  'object',
  'string',
  'symbol',
  'unknown'
])

const JS_BOOLEANS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])

const JS_REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'else',
  'do'
])

const JS_MULTI_OPERATORS = [
  '>>>=',
  '===',
  '!==',
  '>>>',
  '<<=',
  '>>=',
  '**=',
  '&&=',
  '||=',
  '??=',
  '...',
  '=>',
  '??',
  '?.',
  '&&',
  '||',
  '==',
  '!=',
  '<=',
  '>=',
  '<<',
  '>>',
  '**',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^='
]

const JS_SINGLE_OPERATORS = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '=',
  '<',
  '>',
  '!',
  '&',
  '|',
  '^',
  '~',
  '?'
])

const JS_PUNCTUATION = new Set(['(', ')', '{', '}', '[', ']', ',', ';', ':', '.'])

function scanJsNumber(code: string, start: number): number {
  let i = start
  if (code[i] === '0' && i + 1 < code.length) {
    const next = (code[i + 1] ?? '').toLowerCase()
    if (next === 'x') {
      i += 2
      while (i < code.length && (isHexDigit(code[i] ?? '') || code[i] === '_')) i += 1
      if (code[i] === 'n') i += 1
      return i
    }
    if (next === 'b') {
      i += 2
      while (i < code.length && (code[i] === '0' || code[i] === '1' || code[i] === '_')) i += 1
      if (code[i] === 'n') i += 1
      return i
    }
    if (next === 'o') {
      i += 2
      while (i < code.length) {
        const ch = code[i] ?? ''
        if ((ch >= '0' && ch <= '7') || ch === '_') i += 1
        else break
      }
      if (code[i] === 'n') i += 1
      return i
    }
  }
  while (i < code.length && (isDigit(code[i] ?? '') || code[i] === '_')) i += 1
  if (code[i] === '.' && isDigit(code[i + 1] ?? '')) {
    i += 1
    while (i < code.length && (isDigit(code[i] ?? '') || code[i] === '_')) i += 1
  }
  if (code[i] === 'e' || code[i] === 'E') {
    let exp = i + 1
    if (code[exp] === '+' || code[exp] === '-') exp += 1
    if (isDigit(code[exp] ?? '')) {
      i = exp + 1
      while (i < code.length && (isDigit(code[i] ?? '') || code[i] === '_')) i += 1
    }
  }
  if (code[i] === 'n') i += 1
  return i
}

function scanQuotedString(code: string, start: number, quote: string): number {
  let i = start + 1
  while (i < code.length) {
    const ch = code[i]
    if (ch === '\n') break
    if (ch === '\\') {
      i = Math.min(code.length, i + 2)
      continue
    }
    i += 1
    if (ch === quote) break
  }
  return i
}

function scanJsRegex(code: string, start: number): number | null {
  let i = start + 1
  let inClass = false
  while (i < code.length) {
    const ch = code[i]
    if (ch === '\n') return null
    if (ch === '\\') {
      if (i + 1 >= code.length || code[i + 1] === '\n') return null
      i += 2
      continue
    }
    if (ch === '[') {
      inClass = true
      i += 1
      continue
    }
    if (ch === ']') {
      inClass = false
      i += 1
      continue
    }
    if (ch === '/' && !inClass) {
      i += 1
      while (i < code.length && isAlpha(code[i] ?? '')) i += 1
      return i
    }
    i += 1
  }
  return null
}

function tokenizeJsLike(
  code: string,
  isTypeScript: boolean,
  isJsx: boolean
): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  const templateBraceDepths: number[] = []
  let i = 0
  let canStartRegex = true
  let prevWasDot = false

  const scanTemplateSegment = (): void => {
    const segStart = i
    while (i < code.length) {
      const ch = code[i]
      if (ch === '\\') {
        i = Math.min(code.length, i + 2)
        continue
      }
      if (ch === '`') {
        i += 1
        out.pushMultiline('string', code.slice(segStart, i))
        canStartRegex = false
        return
      }
      if (ch === '$' && code[i + 1] === '{') {
        if (i > segStart) {
          out.pushMultiline('string', code.slice(segStart, i))
        }
        out.push('punctuation', '${')
        i += 2
        templateBraceDepths.push(0)
        canStartRegex = true
        prevWasDot = false
        return
      }
      i += 1
    }
    if (i > segStart) {
      out.pushMultiline('string', code.slice(segStart, i))
    }
    canStartRegex = false
  }

  while (i < code.length) {
    const ch = code[i] ?? ''

    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }

    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }

    // Line comment
    if (ch === '/' && code[i + 1] === '/') {
      const start = i
      while (i < code.length && code[i] !== '\n') i += 1
      out.push('comment', code.slice(start, i))
      continue
    }

    // Block comment
    if (ch === '/' && code[i + 1] === '*') {
      const start = i
      i += 2
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
        i += 1
      }
      if (i < code.length) i += 2
      out.pushMultiline('comment', code.slice(start, i))
      continue
    }

    // Regex literal
    if (ch === '/' && canStartRegex) {
      const regexEnd = scanJsRegex(code, i)
      if (regexEnd !== null) {
        out.push('regex', code.slice(i, regexEnd))
        i = regexEnd
        canStartRegex = false
        prevWasDot = false
        continue
      }
    }

    // Strings
    if (ch === '"' || ch === "'") {
      const end = scanQuotedString(code, i, ch)
      out.push('string', code.slice(i, end))
      i = end
      canStartRegex = false
      prevWasDot = false
      continue
    }

    // Template literal start
    if (ch === '`') {
      out.push('string', '`')
      i += 1
      scanTemplateSegment()
      prevWasDot = false
      continue
    }

    // Template interpolation brace tracking
    if (ch === '{' && templateBraceDepths.length > 0) {
      templateBraceDepths[templateBraceDepths.length - 1] =
        (templateBraceDepths[templateBraceDepths.length - 1] ?? 0) + 1
      out.push('punctuation', '{')
      i += 1
      canStartRegex = true
      prevWasDot = false
      continue
    }

    if (ch === '}' && templateBraceDepths.length > 0) {
      const top = templateBraceDepths[templateBraceDepths.length - 1] ?? 0
      if (top === 0) {
        templateBraceDepths.pop()
        out.push('punctuation', '}')
        i += 1
        scanTemplateSegment()
        prevWasDot = false
        continue
      }
      templateBraceDepths[templateBraceDepths.length - 1] = top - 1
      out.push('punctuation', '}')
      i += 1
      canStartRegex = true
      prevWasDot = false
      continue
    }

    // JSX tags when tsx/jsx and in expression start position
    if (isJsx && ch === '<' && canStartRegex) {
      const next = code[i + 1] ?? ''
      if (next === '/' || isAlpha(next) || next === '>') {
        const consumed = tryScanJsxTag(code, i, out)
        if (consumed > i) {
          i = consumed
          canStartRegex = true
          prevWasDot = false
          continue
        }
      }
    }

    // Decorators
    if (ch === '@' && isIdentStart(code[i + 1] ?? '')) {
      const start = i
      i += 2
      while (i < code.length && isIdentPart(code[i] ?? '')) i += 1
      out.push('attribute', code.slice(start, i))
      canStartRegex = false
      prevWasDot = false
      continue
    }

    // Numbers
    if (isDigit(ch) || (ch === '.' && isDigit(code[i + 1] ?? ''))) {
      const end = scanJsNumber(code, i)
      out.push('number', code.slice(i, end))
      i = end
      canStartRegex = false
      prevWasDot = false
      continue
    }

    // Identifiers & keywords
    if (isIdentStart(ch)) {
      const start = i
      i += 1
      while (i < code.length && isIdentPart(code[i] ?? '')) i += 1
      const word = code.slice(start, i)
      const nextChar = peekNextNonSpaceChar(code, i)

      if (prevWasDot) {
        out.push(nextChar === '(' ? 'function' : 'property', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      if (JS_KEYWORDS.has(word) || (isTypeScript && TS_EXTRA_KEYWORDS.has(word))) {
        out.push('keyword', word)
        canStartRegex = JS_REGEX_PRECEDING_KEYWORDS.has(word)
        prevWasDot = false
        continue
      }

      if (JS_BOOLEANS.has(word)) {
        out.push('boolean', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      if (word === 'this' || word === 'super') {
        out.push('variable', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      if (isTypeScript && TS_BUILTIN_TYPES.has(word) && nextChar !== '(') {
        out.push('type', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      if (nextChar === '(') {
        out.push('function', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      if (isPascalTypeName(word)) {
        out.push('type', word)
        canStartRegex = false
        prevWasDot = false
        continue
      }

      out.push('plain', word)
      canStartRegex = false
      prevWasDot = false
      continue
    }

    // Multi-char operators
    let matchedOp: string | null = null
    for (const op of JS_MULTI_OPERATORS) {
      if (code.startsWith(op, i)) {
        matchedOp = op
        break
      }
    }
    if (matchedOp !== null) {
      out.push('operator', matchedOp)
      i += matchedOp.length
      canStartRegex = matchedOp !== '++' && matchedOp !== '--'
      prevWasDot = false
      continue
    }

    if (JS_SINGLE_OPERATORS.has(ch)) {
      out.push('operator', ch)
      i += 1
      canStartRegex = true
      prevWasDot = false
      continue
    }

    if (JS_PUNCTUATION.has(ch)) {
      out.push('punctuation', ch)
      i += 1
      canStartRegex = ch !== ')' && ch !== ']'
      prevWasDot = ch === '.'
      continue
    }

    out.push('plain', ch)
    i += 1
    prevWasDot = false
  }

  return out.lines
}

function tryScanJsxTag(code: string, start: number, out: LineBuilder): number {
  let i = start
  if (code[i] !== '<') return start

  // Fragment <>
  if (code[i + 1] === '>') {
    out.push('punctuation', '<>')
    return i + 2
  }
  // Closing fragment </>
  if (code[i + 1] === '/' && code[i + 2] === '>') {
    out.push('punctuation', '</>')
    return i + 3
  }

  const isClosing = code[i + 1] === '/'
  const nameStart = isClosing ? i + 2 : i + 1
  if (!isAlpha(code[nameStart] ?? '')) return start

  let nameEnd = nameStart + 1
  while (nameEnd < code.length) {
    const ch = code[nameEnd] ?? ''
    if (isIdentPart(ch) || ch === '.' || ch === '-' || ch === ':') {
      nameEnd += 1
    } else {
      break
    }
  }

  const afterName = code[nameEnd] ?? ''
  if (
    afterName !== '>' &&
    afterName !== '/' &&
    afterName !== ' ' &&
    afterName !== '\t' &&
    afterName !== '\n'
  ) {
    return start
  }

  out.push('punctuation', isClosing ? '</' : '<')
  out.push('tag', code.slice(nameStart, nameEnd))
  i = nameEnd

  if (isClosing) {
    while (i < code.length && isAsciiSpace(code[i] ?? '')) {
      out.push('plain', code[i] ?? '')
      i += 1
    }
    if (code[i] === '>') {
      out.push('punctuation', '>')
      i += 1
    }
    return i
  }

  // Scan JSX attributes until > or /> (leaving embedded {expr} untouched to main loop if complex)
  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    if (ch === '/' && code[i + 1] === '>') {
      out.push('punctuation', '/>')
      return i + 2
    }
    if (ch === '>') {
      out.push('punctuation', '>')
      return i + 1
    }
    if (ch === '=') {
      out.push('operator', '=')
      i += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      const end = scanQuotedString(code, i, ch)
      out.push('string', code.slice(i, end))
      i = end
      continue
    }
    if (ch === '{') {
      // Balance braces for attribute expression value
      let depth = 1
      const exprStart = i + 1
      i += 1
      while (i < code.length && depth > 0) {
        const c = code[i] ?? ''
        if (c === '"' || c === "'") {
          i = scanQuotedString(code, i, c)
          continue
        }
        if (c === '`') {
          i += 1
          while (i < code.length && code[i] !== '`') {
            if (code[i] === '\\') {
              i = Math.min(code.length, i + 2)
              continue
            }
            if (code[i] === '$' && code[i + 1] === '{') {
              i += 2
              let interpDepth = 1
              while (i < code.length && interpDepth > 0) {
                const ic = code[i] ?? ''
                if (ic === '"' || ic === "'") {
                  i = scanQuotedString(code, i, ic)
                  continue
                }
                if (ic === '{') interpDepth += 1
                else if (ic === '}') interpDepth -= 1
                i += 1
              }
              continue
            }
            i += 1
          }
          if (code[i] === '`') i += 1
          continue
        }
        if (c === '/' && code[i + 1] === '/') {
          while (i < code.length && code[i] !== '\n') i += 1
          continue
        }
        if (c === '/' && code[i + 1] === '*') {
          i += 2
          while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1
          if (i < code.length) i += 2
          continue
        }
        if (c === '{') depth += 1
        else if (c === '}') depth -= 1
        i += 1
      }
      const exprEnd = depth === 0 ? i - 1 : i
      out.push('punctuation', '{')
      const innerLines = tokenizeJsLike(code.slice(exprStart, exprEnd), true, false)
      for (let li = 0; li < innerLines.length; li += 1) {
        if (li > 0) out.newline()
        for (const tok of innerLines[li] ?? []) {
          out.push(tok.type, tok.value)
        }
      }
      if (depth === 0) {
        out.push('punctuation', '}')
      }
      continue
    }
    if (isIdentStart(ch)) {
      const attrStart = i
      i += 1
      while (
        i < code.length &&
        (isIdentPart(code[i] ?? '') || code[i] === '-' || code[i] === ':')
      ) {
        i += 1
      }
      out.push('attribute', code.slice(attrStart, i))
      continue
    }
    break
  }

  return i
}

function tokenizeJson(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    if (ch === '/' && code[i + 1] === '/') {
      const start = i
      while (i < code.length && code[i] !== '\n') i += 1
      out.push('comment', code.slice(start, i))
      continue
    }
    if (ch === '/' && code[i + 1] === '*') {
      const start = i
      i += 2
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1
      if (i < code.length) i += 2
      out.pushMultiline('comment', code.slice(start, i))
      continue
    }
    if (ch === '"') {
      const end = scanQuotedString(code, i, '"')
      const next = peekNextNonSpaceChar(code, end)
      out.push(next === ':' ? 'property' : 'string', code.slice(i, end))
      i = end
      continue
    }
    if (ch === '-' && isDigit(code[i + 1] ?? '')) {
      const end = scanJsNumber(code, i + 1)
      out.push('number', code.slice(i, end))
      i = end
      continue
    }
    if (isDigit(ch)) {
      const end = scanJsNumber(code, i)
      out.push('number', code.slice(i, end))
      i = end
      continue
    }
    if (isAlpha(ch)) {
      const start = i
      while (i < code.length && isAlpha(code[i] ?? '')) i += 1
      const word = code.slice(start, i)
      out.push(word === 'true' || word === 'false' || word === 'null' ? 'boolean' : 'plain', word)
      continue
    }
    if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ':' || ch === ',') {
      out.push('punctuation', ch)
      i += 1
      continue
    }
    out.push('plain', ch)
    i += 1
  }

  return out.lines
}

function tokenizeHtml(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    // HTML comment <!-- ... -->
    if (code.startsWith('<!--', i)) {
      const start = i
      const closeIdx = code.indexOf('-->', i + 4)
      i = closeIdx >= 0 ? closeIdx + 3 : code.length
      out.pushMultiline('comment', code.slice(start, i))
      continue
    }
    // Doctype or CDATA
    if (ch === '<' && code[i + 1] === '!') {
      const start = i
      const closeIdx = code.indexOf('>', i + 2)
      i = closeIdx >= 0 ? closeIdx + 1 : code.length
      out.pushMultiline('keyword', code.slice(start, i))
      continue
    }
    // XML processing instruction <?...?>
    if (ch === '<' && code[i + 1] === '?') {
      const start = i
      const closeIdx = code.indexOf('?>', i + 2)
      i = closeIdx >= 0 ? closeIdx + 2 : code.length
      out.pushMultiline('keyword', code.slice(start, i))
      continue
    }
    // Opening / closing tag
    if (ch === '<') {
      const isClosing = code[i + 1] === '/'
      const nameStart = isClosing ? i + 2 : i + 1
      if (isAlpha(code[nameStart] ?? '') || code[nameStart] === '_') {
        let nameEnd = nameStart + 1
        while (nameEnd < code.length) {
          const c = code[nameEnd] ?? ''
          if (isIdentPart(c) || c === '-' || c === ':' || c === '.') nameEnd += 1
          else break
        }
        out.push('punctuation', isClosing ? '</' : '<')
        out.push('tag', code.slice(nameStart, nameEnd))
        i = nameEnd

        // Scan attributes until > or />
        while (i < code.length) {
          const tc = code[i] ?? ''
          if (tc === '\n') {
            out.newline()
            i += 1
            continue
          }
          if (isAsciiSpace(tc)) {
            const wsStart = i
            while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
            out.push('plain', code.slice(wsStart, i))
            continue
          }
          if (tc === '/' && code[i + 1] === '>') {
            out.push('punctuation', '/>')
            i += 2
            break
          }
          if (tc === '>') {
            out.push('punctuation', '>')
            i += 1
            break
          }
          if (tc === '=') {
            out.push('operator', '=')
            i += 1
            continue
          }
          if (tc === '"' || tc === "'") {
            const end = scanQuotedString(code, i, tc)
            out.push('string', code.slice(i, end))
            i = end
            continue
          }
          if (isIdentStart(tc) || tc === '@') {
            const attrStart = i
            i += 1
            while (i < code.length) {
              const ac = code[i] ?? ''
              if (isIdentPart(ac) || ac === '-' || ac === ':' || ac === '.') i += 1
              else break
            }
            out.push('attribute', code.slice(attrStart, i))
            continue
          }
          out.push('plain', tc)
          i += 1
        }
        continue
      }
    }
    // HTML entities
    if (ch === '&') {
      let j = i + 1
      if (code[j] === '#') {
        j += 1
        if (code[j] === 'x' || code[j] === 'X') j += 1
      }
      while (j < code.length && j - i < 16 && (isAlpha(code[j] ?? '') || isDigit(code[j] ?? ''))) {
        j += 1
      }
      if (j > i + 1 && code[j] === ';') {
        out.push('variable', code.slice(i, j + 1))
        i = j + 1
        continue
      }
    }

    const textStart = i
    i += 1
    while (i < code.length && code[i] !== '<' && code[i] !== '&' && code[i] !== '\n') {
      i += 1
    }
    out.push('plain', code.slice(textStart, i))
  }

  return out.lines
}

function tokenizeCss(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0
  let braceDepth = 0
  let inValue = false

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    if (ch === '/' && code[i + 1] === '*') {
      const start = i
      i += 2
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1
      if (i < code.length) i += 2
      out.pushMultiline('comment', code.slice(start, i))
      continue
    }
    if (ch === '"' || ch === "'") {
      const end = scanQuotedString(code, i, ch)
      out.push('string', code.slice(i, end))
      i = end
      continue
    }
    if (ch === '{') {
      braceDepth += 1
      inValue = false
      out.push('punctuation', ch)
      i += 1
      continue
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1)
      inValue = false
      out.push('punctuation', ch)
      i += 1
      continue
    }
    if (ch === ';') {
      inValue = false
      out.push('punctuation', ch)
      i += 1
      continue
    }
    if (ch === ':' && braceDepth > 0 && !inValue) {
      inValue = true
      out.push('punctuation', ch)
      i += 1
      continue
    }
    // At-rule
    if (ch === '@' && isAlpha(code[i + 1] ?? '')) {
      const start = i
      i += 2
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '-')) i += 1
      out.push('keyword', code.slice(start, i))
      continue
    }
    // !important
    if (ch === '!' && code.slice(i, i + 10).toLowerCase() === '!important') {
      out.push('keyword', code.slice(i, i + 10))
      i += 10
      continue
    }
    // CSS custom property --name
    if (
      ch === '-' &&
      code[i + 1] === '-' &&
      (isIdentStart(code[i + 2] ?? '') || isDigit(code[i + 2] ?? ''))
    ) {
      const start = i
      i += 2
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '-')) i += 1
      out.push('variable', code.slice(start, i))
      continue
    }
    // Hex color or ID selector
    if (ch === '#') {
      const start = i
      i += 1
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '-')) i += 1
      out.push(inValue ? 'number' : 'type', code.slice(start, i))
      continue
    }
    // Numbers with optional units (e.g. 12px, 1.5rem, 50%)
    if (isDigit(ch) || ((ch === '.' || ch === '-') && isDigit(code[i + 1] ?? ''))) {
      const start = i
      if (ch === '-') i += 1
      while (i < code.length && isDigit(code[i] ?? '')) i += 1
      if (code[i] === '.' && isDigit(code[i + 1] ?? '')) {
        i += 1
        while (i < code.length && isDigit(code[i] ?? '')) i += 1
      }
      if (code[i] === '%') {
        i += 1
      } else {
        while (i < code.length && isAlpha(code[i] ?? '')) i += 1
      }
      out.push('number', code.slice(start, i))
      continue
    }
    // Class selector .foo
    if (ch === '.' && !inValue && (isIdentStart(code[i + 1] ?? '') || code[i + 1] === '-')) {
      const start = i
      i += 1
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '-')) i += 1
      out.push('type', code.slice(start, i))
      continue
    }
    // Identifiers / properties / functions
    if (isAlpha(ch) || ch === '_' || (ch === '-' && isAlpha(code[i + 1] ?? ''))) {
      const start = i
      i += 1
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '-')) i += 1
      const word = code.slice(start, i)
      const next = code[i] ?? ''
      if (next === '(') {
        out.push('function', word)
      } else if (braceDepth > 0 && !inValue && peekNextNonSpaceChar(code, i) === ':') {
        out.push('property', word)
      } else if (braceDepth === 0) {
        out.push('tag', word)
      } else {
        out.push('plain', word)
      }
      continue
    }
    if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === ',' || ch === ':') {
      out.push('punctuation', ch)
      i += 1
      continue
    }
    out.push('plain', ch)
    i += 1
  }

  return out.lines
}

const PYTHON_KEYWORDS = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'case',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'match',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield'
])

const PYTHON_BOOLEANS = new Set(['True', 'False', 'None'])

const PYTHON_TYPES = new Set([
  'Any',
  'Callable',
  'Dict',
  'List',
  'Mapping',
  'Optional',
  'Sequence',
  'Set',
  'Tuple',
  'Union',
  'bool',
  'bytes',
  'dict',
  'float',
  'int',
  'list',
  'object',
  'set',
  'str',
  'tuple'
])

const PYTHON_STRING_PREFIXES = new Set(['r', 'f', 'b', 'u', 'rf', 'fr', 'rb', 'br'])

function tokenizePython(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0
  let prevKeyword = ''

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      prevKeyword = ''
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    if (ch === '#') {
      const start = i
      while (i < code.length && code[i] !== '\n') i += 1
      out.push('comment', code.slice(start, i))
      continue
    }
    // Prefixed or unprefixed strings (including triple-quoted)
    let prefixLen = 0
    if (isAlpha(ch)) {
      const two = code.slice(i, i + 2).toLowerCase()
      const one = ch.toLowerCase()
      if (PYTHON_STRING_PREFIXES.has(two) && (code[i + 2] === '"' || code[i + 2] === "'")) {
        prefixLen = 2
      } else if (PYTHON_STRING_PREFIXES.has(one) && (code[i + 1] === '"' || code[i + 1] === "'")) {
        prefixLen = 1
      }
    }
    const quoteChar = code[i + prefixLen] ?? ''
    if (quoteChar === '"' || quoteChar === "'") {
      const start = i
      const triple = quoteChar + quoteChar + quoteChar
      if (code.startsWith(triple, i + prefixLen)) {
        i += prefixLen + 3
        while (i < code.length) {
          if (code[i] === '\\') {
            i = Math.min(code.length, i + 2)
            continue
          }
          if (code.startsWith(triple, i)) {
            i += 3
            break
          }
          i += 1
        }
        out.pushMultiline('string', code.slice(start, i))
      } else {
        const end = scanQuotedString(code, i + prefixLen, quoteChar)
        out.push('string', code.slice(start, end))
        i = end
      }
      prevKeyword = ''
      continue
    }
    // Decorator
    if (ch === '@' && isIdentStart(code[i + 1] ?? '')) {
      const start = i
      i += 2
      while (i < code.length && (isIdentPart(code[i] ?? '') || code[i] === '.')) i += 1
      out.push('attribute', code.slice(start, i))
      prevKeyword = ''
      continue
    }
    // Number
    if (isDigit(ch) || (ch === '.' && isDigit(code[i + 1] ?? ''))) {
      let end = scanJsNumber(code, i)
      if (code[end] === 'j' || code[end] === 'J') end += 1
      out.push('number', code.slice(i, end))
      i = end
      prevKeyword = ''
      continue
    }
    // Identifiers & keywords
    if (isAlpha(ch) || ch === '_') {
      const start = i
      i += 1
      while (
        i < code.length &&
        (isAlpha(code[i] ?? '') || isDigit(code[i] ?? '') || code[i] === '_')
      ) {
        i += 1
      }
      const word = code.slice(start, i)
      const next = peekNextNonSpaceChar(code, i)

      if (PYTHON_KEYWORDS.has(word)) {
        out.push('keyword', word)
        prevKeyword = word
        continue
      }
      if (PYTHON_BOOLEANS.has(word)) {
        out.push('boolean', word)
        prevKeyword = ''
        continue
      }
      if (word === 'self' || word === 'cls') {
        out.push('variable', word)
        prevKeyword = ''
        continue
      }
      if (prevKeyword === 'def') {
        out.push('function', word)
        prevKeyword = ''
        continue
      }
      if (prevKeyword === 'class') {
        out.push('type', word)
        prevKeyword = ''
        continue
      }
      if (PYTHON_TYPES.has(word) && next !== '(') {
        out.push('type', word)
        prevKeyword = ''
        continue
      }
      if (next === '(') {
        out.push('function', word)
        prevKeyword = ''
        continue
      }
      if (isPascalTypeName(word)) {
        out.push('type', word)
        prevKeyword = ''
        continue
      }
      out.push('plain', word)
      prevKeyword = ''
      continue
    }
    if (JS_PUNCTUATION.has(ch)) {
      out.push('punctuation', ch)
      i += 1
      continue
    }
    if (JS_SINGLE_OPERATORS.has(ch)) {
      out.push('operator', ch)
      i += 1
      continue
    }
    out.push('plain', ch)
    i += 1
  }

  return out.lines
}

const SQL_KEYWORDS = new Set([
  'ALL',
  'ALTER',
  'ANALYZE',
  'AND',
  'AS',
  'ASC',
  'BEGIN',
  'BETWEEN',
  'BY',
  'CASE',
  'CHECK',
  'COLUMN',
  'COMMIT',
  'CONSTRAINT',
  'CREATE',
  'CROSS',
  'DEFAULT',
  'DELETE',
  'DESC',
  'DISTINCT',
  'DROP',
  'ELSE',
  'END',
  'EXCEPT',
  'EXISTS',
  'EXPLAIN',
  'FOREIGN',
  'FROM',
  'FULL',
  'GROUP',
  'HAVING',
  'IF',
  'ILIKE',
  'IN',
  'INDEX',
  'INNER',
  'INSERT',
  'INTERSECT',
  'INTO',
  'IS',
  'JOIN',
  'KEY',
  'LEFT',
  'LIKE',
  'LIMIT',
  'NOT',
  'OFFSET',
  'ON',
  'OR',
  'ORDER',
  'OUTER',
  'OVER',
  'PARTITION',
  'PRIMARY',
  'RECURSIVE',
  'REFERENCES',
  'RETURNING',
  'RIGHT',
  'ROLLBACK',
  'SELECT',
  'SET',
  'TABLE',
  'THEN',
  'UNION',
  'UNIQUE',
  'UPDATE',
  'USING',
  'VALUES',
  'VIEW',
  'WHEN',
  'WHERE',
  'WITH'
])

const SQL_TYPES = new Set([
  'BIGINT',
  'BOOL',
  'BOOLEAN',
  'BYTEA',
  'CHAR',
  'DATE',
  'DECIMAL',
  'DOUBLE',
  'FLOAT',
  'INT',
  'INTEGER',
  'JSON',
  'JSONB',
  'NUMERIC',
  'REAL',
  'SERIAL',
  'SMALLINT',
  'TEXT',
  'TIME',
  'TIMESTAMP',
  'TIMESTAMPTZ',
  'UUID',
  'VARCHAR'
])

function tokenizeSql(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    if (ch === '-' && code[i + 1] === '-') {
      const start = i
      while (i < code.length && code[i] !== '\n') i += 1
      out.push('comment', code.slice(start, i))
      continue
    }
    if (ch === '/' && code[i + 1] === '*') {
      const start = i
      i += 2
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1
      if (i < code.length) i += 2
      out.pushMultiline('comment', code.slice(start, i))
      continue
    }
    // Single-quoted SQL string with '' escaping
    if (ch === "'") {
      const start = i
      i += 1
      while (i < code.length) {
        if (code[i] === "'") {
          i += 1
          if (code[i] === "'") {
            i += 1
            continue
          }
          break
        }
        i += 1
      }
      out.pushMultiline('string', code.slice(start, i))
      continue
    }
    // Quoted identifier
    if (ch === '"' || ch === '`') {
      const end = scanQuotedString(code, i, ch)
      out.push('variable', code.slice(i, end))
      i = end
      continue
    }
    // Parameter placeholders ($1, :name)
    if (ch === '$' && isDigit(code[i + 1] ?? '')) {
      const start = i
      i += 2
      while (i < code.length && isDigit(code[i] ?? '')) i += 1
      out.push('variable', code.slice(start, i))
      continue
    }
    if (isDigit(ch) || (ch === '.' && isDigit(code[i + 1] ?? ''))) {
      const end = scanJsNumber(code, i)
      out.push('number', code.slice(i, end))
      i = end
      continue
    }
    if (isAlpha(ch) || ch === '_') {
      const start = i
      i += 1
      while (
        i < code.length &&
        (isAlpha(code[i] ?? '') || isDigit(code[i] ?? '') || code[i] === '_')
      ) {
        i += 1
      }
      const word = code.slice(start, i)
      const upper = word.toUpperCase()
      const next = peekNextNonSpaceChar(code, i)
      if (upper === 'TRUE' || upper === 'FALSE' || upper === 'NULL') {
        out.push('boolean', word)
      } else if (SQL_KEYWORDS.has(upper)) {
        out.push('keyword', word)
      } else if (SQL_TYPES.has(upper)) {
        out.push('type', word)
      } else if (next === '(') {
        out.push('function', word)
      } else {
        out.push('plain', word)
      }
      continue
    }
    if (JS_PUNCTUATION.has(ch)) {
      out.push('punctuation', ch)
      i += 1
      continue
    }
    if (JS_SINGLE_OPERATORS.has(ch)) {
      out.push('operator', ch)
      i += 1
      continue
    }
    out.push('plain', ch)
    i += 1
  }

  return out.lines
}

const YAML_BOOLEANS = new Set(['true', 'false', 'null', '~', 'yes', 'no', 'on', 'off'])

function tokenizeYaml(code: string): readonly (readonly CodeToken[])[] {
  const rawLines = code.split('\n')
  return rawLines.map((line) => tokenizeYamlLine(line))
}

function tokenizeYamlLine(line: string): readonly CodeToken[] {
  if (line.length === 0) return []
  const tokens: CodeToken[] = []
  const push = (type: CodeTokenType, value: string): void => {
    if (value.length === 0) return
    const last = tokens[tokens.length - 1]
    if (last && last.type === type) {
      tokens[tokens.length - 1] = { type, value: last.value + value }
    } else {
      tokens.push({ type, value })
    }
  }

  let i = 0
  // Leading indent
  while (i < line.length && isAsciiSpace(line[i] ?? '')) i += 1
  if (i > 0) push('plain', line.slice(0, i))

  const rest = line.slice(i)
  if (rest.startsWith('#')) {
    push('comment', rest)
    return tokens
  }
  if (rest === '---' || rest === '...') {
    push('keyword', rest)
    return tokens
  }

  // Optional list item marker `- `
  if (line[i] === '-' && (i + 1 === line.length || isAsciiSpace(line[i + 1] ?? ''))) {
    push('punctuation', '-')
    i += 1
    const wsStart = i
    while (i < line.length && isAsciiSpace(line[i] ?? '')) i += 1
    if (i > wsStart) push('plain', line.slice(wsStart, i))
  }

  // Check for mapping key (`key:`)
  const colonIdx = findYamlMappingColon(line, i)
  if (colonIdx > i) {
    push('property', line.slice(i, colonIdx))
    push('punctuation', ':')
    i = colonIdx + 1
  }

  // Tokenize value section
  while (i < line.length) {
    const ch = line[i] ?? ''
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < line.length && isAsciiSpace(line[i] ?? '')) i += 1
      push('plain', line.slice(wsStart, i))
      continue
    }
    if (ch === '#' && (i === 0 || isAsciiSpace(line[i - 1] ?? ''))) {
      push('comment', line.slice(i))
      break
    }
    if (ch === '"' || ch === "'") {
      const end = scanQuotedString(line, i, ch)
      push('string', line.slice(i, end))
      i = end
      continue
    }
    if ((ch === '&' || ch === '*') && isIdentStart(line[i + 1] ?? '')) {
      const start = i
      i += 1
      while (i < line.length && !isAsciiSpace(line[i] ?? '') && line[i] !== ',') i += 1
      push('variable', line.slice(start, i))
      continue
    }
    if (ch === '!') {
      const start = i
      while (i < line.length && !isAsciiSpace(line[i] ?? '')) i += 1
      push('type', line.slice(start, i))
      continue
    }
    if (
      ch === '[' ||
      ch === ']' ||
      ch === '{' ||
      ch === '}' ||
      ch === ',' ||
      ch === '|' ||
      ch === '>'
    ) {
      push('punctuation', ch)
      i += 1
      continue
    }

    const start = i
    while (
      i < line.length &&
      !isAsciiSpace(line[i] ?? '') &&
      line[i] !== ',' &&
      line[i] !== ']' &&
      line[i] !== '}' &&
      !(line[i] === '#' && i > start && isAsciiSpace(line[i - 1] ?? ''))
    ) {
      i += 1
    }
    const word = line.slice(start, i)
    if (YAML_BOOLEANS.has(word.toLowerCase())) {
      push('boolean', word)
    } else if (
      /^-?(?:0[xX][0-9a-fA-F][0-9a-fA-F_]*|0[oO][0-7][0-7_]*|0[bB][01][01_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)$/.test(
        word
      )
    ) {
      push('number', word)
    } else {
      push('string', word)
    }
  }

  return tokens
}

function findYamlMappingColon(line: string, start: number): number {
  let inQuote: string | null = null
  for (let i = start; i < line.length; i += 1) {
    const ch = line[i] ?? ''
    if (inQuote) {
      if (ch === '\\') {
        i += 1
        continue
      }
      if (ch === inQuote) inQuote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch
      continue
    }
    if (ch === '#') return -1
    if (ch === ':' && (i + 1 === line.length || isAsciiSpace(line[i + 1] ?? ''))) {
      return i
    }
  }
  return -1
}

function tokenizeMarkdown(
  code: string,
  allowNestedCodeBlocks: boolean
): readonly (readonly CodeToken[])[] {
  const rawLines = code.split('\n')
  const result: CodeToken[][] = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let fenceLang = 'plain'
  let fenceBuffer: string[] = []

  const flushFenceBuffer = (): void => {
    if (fenceBuffer.length === 0) return
    const innerCanonical = toCanonicalLanguage(fenceLang)
    if (allowNestedCodeBlocks && innerCanonical !== 'markdown' && innerCanonical !== 'plain') {
      const innerTokens = tokenizeCode(fenceBuffer.join('\n'), fenceLang)
      for (const lineTokens of innerTokens) {
        result.push([...lineTokens])
      }
    } else {
      for (const line of fenceBuffer) {
        result.push(line.length > 0 ? [{ type: 'string', value: line }] : [])
      }
    }
    fenceBuffer = []
  }

  for (const line of rawLines) {
    const trimmed = line.trimStart()
    if (!inFence) {
      const fenceMatch = /^(```+|~~~+)(.*)$/.exec(trimmed)
      if (fenceMatch) {
        inFence = true
        fenceChar = fenceMatch[1]?.[0] ?? '`'
        fenceLen = fenceMatch[1]?.length ?? 3
        const info = (fenceMatch[2] ?? '').trim()
        fenceLang = info.split(/\s+/)[0] ?? 'plain'
        const leadingLen = line.length - trimmed.length
        const lineTokens: CodeToken[] = []
        if (leadingLen > 0) lineTokens.push({ type: 'plain', value: line.slice(0, leadingLen) })
        lineTokens.push({ type: 'punctuation', value: fenceMatch[1] ?? '```' })
        if (info.length > 0) {
          const infoOffset = (fenceMatch[2] ?? '').indexOf(info)
          if (infoOffset > 0) {
            lineTokens.push({ type: 'plain', value: (fenceMatch[2] ?? '').slice(0, infoOffset) })
          }
          lineTokens.push({ type: 'type', value: (fenceMatch[2] ?? '').slice(infoOffset) })
        }
        result.push(lineTokens)
        continue
      }
      result.push(tokenizeMarkdownInlineLine(line))
    } else {
      const closeRe = fenceChar === '~' ? /^~+\s*$/ : /^`+\s*$/
      const markerCount = trimmed.replace(/\s+$/, '').length
      if (closeRe.test(trimmed) && markerCount >= fenceLen) {
        flushFenceBuffer()
        inFence = false
        result.push([{ type: 'punctuation', value: line }])
      } else {
        fenceBuffer.push(line)
      }
    }
  }

  if (inFence) {
    flushFenceBuffer()
  }

  return result
}

function tokenizeMarkdownInlineLine(line: string): CodeToken[] {
  if (line.length === 0) return []
  // ATX Heading
  if (/^\s{0,3}#{1,6}(?:\s|$)/.test(line)) {
    return [{ type: 'heading', value: line }]
  }
  // Horizontal rule
  if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)) {
    return [{ type: 'punctuation', value: line }]
  }

  const tokens: CodeToken[] = []
  const push = (type: CodeTokenType, value: string): void => {
    if (value.length === 0) return
    const last = tokens[tokens.length - 1]
    if (last && last.type === type) {
      tokens[tokens.length - 1] = { type, value: last.value + value }
    } else {
      tokens.push({ type, value })
    }
  }

  let i = 0
  // Leading blockquote / list marker
  const prefixMatch = /^(\s*)(>+|\d+\.|[-*+])(\s+)/.exec(line)
  if (prefixMatch) {
    if (prefixMatch[1]) push('plain', prefixMatch[1])
    push(prefixMatch[2]?.startsWith('>') ? 'punctuation' : 'keyword', prefixMatch[2] ?? '')
    if (prefixMatch[3]) push('plain', prefixMatch[3])
    i = prefixMatch[0].length
    // Task list checkbox
    if (line.startsWith('[ ]', i) || line.startsWith('[x]', i) || line.startsWith('[X]', i)) {
      push('boolean', line.slice(i, i + 3))
      i += 3
    }
  }

  while (i < line.length) {
    const ch = line[i] ?? ''
    // Inline code `...`
    if (ch === '`') {
      const closeIdx = line.indexOf('`', i + 1)
      if (closeIdx > i) {
        push('string', line.slice(i, closeIdx + 1))
        i = closeIdx + 1
        continue
      }
    }
    // Links & images [text](url)
    if (ch === '[' || (ch === '!' && line[i + 1] === '[')) {
      const openBracket = ch === '!' ? i + 1 : i
      const closeBracket = line.indexOf(']', openBracket + 1)
      if (closeBracket > openBracket && line[closeBracket + 1] === '(') {
        const closeParen = line.indexOf(')', closeBracket + 2)
        if (closeParen > closeBracket + 1) {
          if (ch === '!') push('punctuation', '!')
          push('punctuation', '[')
          push('variable', line.slice(openBracket + 1, closeBracket))
          push('punctuation', '](')
          push('string', line.slice(closeBracket + 2, closeParen))
          push('punctuation', ')')
          i = closeParen + 1
          continue
        }
      }
    }
    // Bold **...** or __...__
    if ((ch === '*' && line[i + 1] === '*') || (ch === '_' && line[i + 1] === '_')) {
      const delim = ch + ch
      const closeIdx = line.indexOf(delim, i + 2)
      if (closeIdx > i + 2) {
        push('keyword', line.slice(i, closeIdx + 2))
        i = closeIdx + 2
        continue
      }
    }
    // Italic *...*
    if (ch === '*' && line[i + 1] !== '*' && !isAsciiSpace(line[i + 1] ?? '')) {
      const closeIdx = line.indexOf('*', i + 1)
      if (closeIdx > i + 1) {
        push('type', line.slice(i, closeIdx + 1))
        i = closeIdx + 1
        continue
      }
    }
    push('plain', ch)
    i += 1
  }

  return tokens
}

const BASH_KEYWORDS = new Set([
  'break',
  'case',
  'continue',
  'declare',
  'do',
  'done',
  'elif',
  'else',
  'esac',
  'eval',
  'exec',
  'exit',
  'export',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'local',
  'readonly',
  'return',
  'set',
  'shift',
  'source',
  'then',
  'trap',
  'typeset',
  'unset',
  'until',
  'while'
])

const BASH_BUILTINS = new Set([
  'awk',
  'cat',
  'cd',
  'chmod',
  'chown',
  'cp',
  'curl',
  'docker',
  'echo',
  'find',
  'git',
  'grep',
  'head',
  'jq',
  'kubectl',
  'ls',
  'mkdir',
  'mv',
  'node',
  'npm',
  'pnpm',
  'printf',
  'python',
  'python3',
  'rg',
  'rm',
  'sed',
  'sudo',
  'tail',
  'tee',
  'test',
  'xargs',
  'yarn'
])

function tokenizeBash(code: string): readonly (readonly CodeToken[])[] {
  const out = createLineBuilder()
  let i = 0

  while (i < code.length) {
    const ch = code[i] ?? ''
    if (ch === '\n') {
      out.newline()
      i += 1
      continue
    }
    if (isAsciiSpace(ch)) {
      const wsStart = i
      while (i < code.length && isAsciiSpace(code[i] ?? '')) i += 1
      out.push('plain', code.slice(wsStart, i))
      continue
    }
    // Comments & shebang
    if (ch === '#' && (i === 0 || isAsciiSpace(code[i - 1] ?? '') || code[i - 1] === '\n')) {
      const start = i
      while (i < code.length && code[i] !== '\n') i += 1
      out.push('comment', code.slice(start, i))
      continue
    }
    // Single-quoted literal string
    if (ch === "'") {
      const start = i
      i += 1
      while (i < code.length && code[i] !== "'" && code[i] !== '\n') i += 1
      if (code[i] === "'") i += 1
      out.push('string', code.slice(start, i))
      continue
    }
    // Double-quoted string with $VAR interpolation
    if (ch === '"') {
      out.push('string', '"')
      i += 1
      let segStart = i
      while (i < code.length && code[i] !== '"' && code[i] !== '\n') {
        if (code[i] === '\\') {
          i = Math.min(code.length, i + 2)
          continue
        }
        if (code[i] === '$') {
          if (i > segStart) out.push('string', code.slice(segStart, i))
          const varEnd = scanBashVariable(code, i)
          out.push('variable', code.slice(i, varEnd))
          i = varEnd
          segStart = i
          continue
        }
        i += 1
      }
      if (i > segStart) out.push('string', code.slice(segStart, i))
      if (code[i] === '"') {
        out.push('string', '"')
        i += 1
      }
      continue
    }
    // Variables $VAR / ${VAR} / $1
    if (ch === '$') {
      const end = scanBashVariable(code, i)
      out.push('variable', code.slice(i, end))
      i = end
      continue
    }
    // Flags --flag or -f
    if (
      ch === '-' &&
      (i === 0 || isAsciiSpace(code[i - 1] ?? '') || code[i - 1] === '\n') &&
      (code[i + 1] === '-' || isAlpha(code[i + 1] ?? ''))
    ) {
      const start = i
      i += 1
      while (
        i < code.length &&
        (isAlpha(code[i] ?? '') || isDigit(code[i] ?? '') || code[i] === '-')
      ) {
        i += 1
      }
      out.push('attribute', code.slice(start, i))
      continue
    }
    // Operators
    if (
      code.startsWith('&&', i) ||
      code.startsWith('||', i) ||
      code.startsWith('>>', i) ||
      code.startsWith('<<', i)
    ) {
      out.push('operator', code.slice(i, i + 2))
      i += 2
      continue
    }
    if (ch === '|' || ch === '>' || ch === '<' || ch === '=' || ch === '&') {
      out.push('operator', ch)
      i += 1
      continue
    }
    if (
      ch === ';' ||
      ch === '(' ||
      ch === ')' ||
      ch === '{' ||
      ch === '}' ||
      ch === '[' ||
      ch === ']'
    ) {
      out.push('punctuation', ch)
      i += 1
      continue
    }
    const prevCh = code[i - 1] ?? ''
    if (
      (isDigit(ch) || (ch === '.' && isDigit(code[i + 1] ?? ''))) &&
      (i === 0 ||
        isAsciiSpace(prevCh) ||
        prevCh === '=' ||
        prevCh === '(' ||
        prevCh === ',' ||
        prevCh === ':' ||
        prevCh === '+' ||
        prevCh === '-' ||
        prevCh === '*' ||
        prevCh === '/')
    ) {
      const end = scanJsNumber(code, i)
      out.push('number', code.slice(i, end))
      i = end
      continue
    }
    if (isAlpha(ch) || ch === '_') {
      const start = i
      i += 1
      while (
        i < code.length &&
        (isAlpha(code[i] ?? '') || isDigit(code[i] ?? '') || code[i] === '_' || code[i] === '-')
      ) {
        i += 1
      }
      const word = code.slice(start, i)
      if (code[i] === '=') {
        out.push('variable', word)
      } else if (word === 'true' || word === 'false') {
        out.push('boolean', word)
      } else if (BASH_KEYWORDS.has(word)) {
        out.push('keyword', word)
      } else if (BASH_BUILTINS.has(word)) {
        out.push('function', word)
      } else {
        out.push('plain', word)
      }
      continue
    }
    out.push('plain', ch)
    i += 1
  }

  return out.lines
}

function scanBashVariable(code: string, start: number): number {
  let i = start + 1
  if (code[i] === '{') {
    i += 1
    while (i < code.length && code[i] !== '}' && code[i] !== '\n') i += 1
    if (code[i] === '}') i += 1
    return i
  }
  if (code[i] === '(') {
    return i + 1
  }
  const special = code[i] ?? ''
  if (
    special === '?' ||
    special === '@' ||
    special === '#' ||
    special === '*' ||
    special === '$' ||
    special === '!' ||
    isDigit(special)
  ) {
    return i + 1
  }
  while (i < code.length && (isAlpha(code[i] ?? '') || isDigit(code[i] ?? '') || code[i] === '_')) {
    i += 1
  }
  return i
}
