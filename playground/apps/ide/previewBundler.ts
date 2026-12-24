// Pure TypeScript bundler, local relative-import resolver, themed Live Preview builder, JSON diagnostics, formatting, and search helpers for Code Studio (playground-only).
import type { CodeEditorDiagnostic } from '@jeryfan/kumi/code-editor'
import type { LogLevel } from '@jeryfan/kumi/log-viewer'
import type { KumiThemeMode } from '@jeryfan/kumi/themes'
import { deriveFolderFromPath, getFileExtension } from './starterFiles.js'
import type { BackendSearchHit, CodeWorkspaceFile } from './types.js'

const PREVIEW_SCRIPT_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mts', 'mjs'])
const PREVIEW_RELEVANT_EXTENSIONS = new Set(['html', 'htm', 'css', 'ts', 'tsx', 'js', 'jsx'])

export function isPreviewRelevantFile(file: CodeWorkspaceFile): boolean {
  if (file.binaryResource) return false
  return PREVIEW_RELEVANT_EXTENSIONS.has(getFileExtension(file.name))
}

export function toLogLevel(raw?: string): LogLevel {
  switch (raw) {
    case 'debug':
    case 'info':
    case 'warn':
    case 'error':
    case 'success':
      return raw
    case 'warning':
      return 'warn'
    default:
      return 'info'
  }
}

export function toDiagnosticSeverity(raw?: string): 'error' | 'warning' | 'info' {
  if (raw === 'warning' || raw === 'info') return raw
  return 'error'
}

export function validateJsonDiagnostics(content: string): readonly CodeEditorDiagnostic[] {
  if (!content.trim()) {
    return [
      { line: 1, column: 1, severity: 'warning', message: 'JSON file is empty.', source: 'JSON' }
    ]
  }
  try {
    JSON.parse(content)
    return []
  } catch (err) {
    // Why: Surface real JSON syntax error locations inside CodeEditor's diagnostics gutter.
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax'
    let line = 1
    let column = 1
    const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message)
    if (lineColMatch) {
      line = Math.max(1, Number(lineColMatch[1]))
      column = Math.max(1, Number(lineColMatch[2]))
    } else {
      const posMatch = /position\s+(\d+)/i.exec(message)
      if (posMatch) {
        const pos = Math.min(content.length, Math.max(0, Number(posMatch[1])))
        const prefix = content.slice(0, pos)
        const lines = prefix.split('\n')
        line = lines.length
        column = (lines[lines.length - 1]?.length ?? 0) + 1
      }
    }
    return [{ line, column, severity: 'error', message, source: 'JSON' }]
  }
}

export function formatWorkspaceCode(content: string, language: string, name: string): string {
  const ext = getFileExtension(name)
  if (language === 'json' || ext === 'json') {
    const parsed: unknown = JSON.parse(content)
    return `${JSON.stringify(parsed, null, 2)}\n`
  }
  const normalized = content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()
  return normalized.length > 0 ? `${normalized}\n` : ''
}

function stripParamTypes(rawParams: string): string {
  if (!rawParams.trim()) return ''
  return rawParams
    .split(',')
    .map((chunk) => {
      const trimmed = chunk.trim()
      if (!trimmed) return ''
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx >= 0) {
        const left = trimmed.slice(0, eqIdx).trim()
        const right = trimmed.slice(eqIdx + 1).trim()
        const namePart = left.split(':')[0]?.replace(/\?$/, '').trim() ?? left
        return `${namePart} = ${right}`
      }
      return trimmed.split(':')[0]?.replace(/\?$/, '').trim() ?? trimmed
    })
    .filter((p) => p.length > 0)
    .join(', ')
}

function removeInterfaceBlocks(source: string): string {
  const out: string[] = []
  let idx = 0
  const len = source.length
  const ifaceRe = /(?:^|\n)[ \t]*(?:export[ \t]+)?interface[ \t]+[A-Za-z_$][\w$]*(?:[^{]*)\{/g
  let match = ifaceRe.exec(source)
  while (match) {
    const start = match.index
    out.push(source.slice(idx, start))
    let braceDepth = 1
    let cursor = ifaceRe.lastIndex
    while (cursor < len && braceDepth > 0) {
      const ch = source[cursor]
      if (ch === '{') braceDepth += 1
      else if (ch === '}') braceDepth -= 1
      cursor += 1
    }
    idx = cursor
    ifaceRe.lastIndex = cursor
    match = ifaceRe.exec(source)
  }
  out.push(source.slice(idx))
  return out.join('')
}

export function stripTypeScriptToJs(source: string): string {
  let code = source.replace(/\r\n/g, '\n')
  // Remove import statements (single and multi-line)
  code = code.replace(/^[ \t]*import[\s\S]*?from[ \t]+['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
  code = code.replace(/^[ \t]*import[ \t]+['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
  // Remove interface blocks and type aliases
  code = removeInterfaceBlocks(code)
  code = code.replace(/^[ \t]*(?:export[ \t]+)?type[ \t]+[A-Za-z_$][\w$]*[ \t]*=[^\n]+$/gm, '')
  // Strip export keywords
  code = code.replace(/^[ \t]*export[ \t]+default[ \t]+/gm, '')
  code = code.replace(
    /^[ \t]*export[ \t]+(?=(?:async[ \t]+)?(?:function|const|let|var|class)\b)/gm,
    ''
  )
  // Strip variable declaration type annotations before '='
  code = code.replace(
    /\b(const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*:[ \t]*[^=\n]+(?=[ \t]*=)/g,
    '$1 $2'
  )
  // Strip function parameter types & return types
  code = code.replace(
    /\b(async[ \t]+)?function[ \t]+([A-Za-z_$][\w$]*)[ \t]*\(([^)]*)\)(?:[ \t]*:[ \t]*[^{]+)?[ \t]*\{/g,
    (_m, asyncPrefix: string | undefined, fnName: string, params: string) =>
      `${asyncPrefix ?? ''}function ${fnName}(${stripParamTypes(params)}) {`
  )
  // Strip arrow parameter types `(a: number, b: string) =>`
  code = code.replace(
    /\(([^()]*:[ \t]*[^()]+)\)(?:[ \t]*:[ \t]*[^=\n]+)?[ \t]*=>/g,
    (_m, params: string) => `(${stripParamTypes(params)}) =>`
  )
  // Strip `as const`
  code = code.replace(/\s+as\s+const\b/g, '')
  return code
}

function escapeScriptClose(code: string): string {
  return code.replace(/<\/script>/gi, '<\\/script>')
}

function normalizeRelativeImportPath(fromFilePath: string, specifier: string): string {
  const fromDir = deriveFolderFromPath(fromFilePath)
  const baseParts = fromDir ? fromDir.split('/').filter(Boolean) : []
  const specParts = specifier.split('/')
  const stack = [...baseParts]
  for (const part of specParts) {
    if (!part || part === '.') continue
    if (part === '..') {
      stack.pop()
    } else {
      stack.push(part)
    }
  }
  return stack.join('/')
}

function extractRelativeImportSpecifiers(source: string): readonly string[] {
  const specs: string[] = []
  const fromRe = /(?:^|\n)[ \t]*import[\s\S]*?from[ \t]+['"](\.[^'"]+)['"]/g
  let match = fromRe.exec(source)
  while (match) {
    const spec = match[1]
    if (spec) specs.push(spec)
    match = fromRe.exec(source)
  }
  const bareRe = /(?:^|\n)[ \t]*import[ \t]+['"](\.[^'"]+)['"]/g
  match = bareRe.exec(source)
  while (match) {
    const spec = match[1]
    if (spec) specs.push(spec)
    match = bareRe.exec(source)
  }
  return specs
}

function resolveWorkspaceModule(
  fromFilePath: string,
  specifier: string,
  byPath: ReadonlyMap<string, CodeWorkspaceFile>
): CodeWorkspaceFile | undefined {
  const normalized = normalizeRelativeImportPath(fromFilePath, specifier)
  const strippedJsExt = normalized.replace(/\.(?:[cm]?js|jsx)$/i, '')
  const candidates = [
    normalized,
    `${normalized}.ts`,
    `${normalized}.tsx`,
    `${normalized}.js`,
    `${normalized}.jsx`,
    `${normalized}/index.ts`,
    `${normalized}/index.tsx`,
    `${normalized}/index.js`,
    `${strippedJsExt}.ts`,
    `${strippedJsExt}.tsx`,
    `${strippedJsExt}.js`,
    `${strippedJsExt}.jsx`
  ]
  for (const candidate of candidates) {
    const found = byPath.get(candidate)
    if (
      found &&
      !found.binaryResource &&
      PREVIEW_SCRIPT_EXTENSIONS.has(getFileExtension(found.name))
    ) {
      return found
    }
  }
  return undefined
}

function collectLocalModuleBundle(
  entryFiles: readonly CodeWorkspaceFile[],
  allFiles: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  overrideContentById?: Readonly<Record<string, string>>
): readonly string[] {
  const byPath = new Map<string, CodeWorkspaceFile>()
  for (const file of allFiles) {
    byPath.set(file.path, file)
  }

  const visited = new Set<string>()
  const visiting = new Set<string>()
  const orderedParts: string[] = []

  const visit = (file: CodeWorkspaceFile) => {
    if (visited.has(file.id) || visiting.has(file.id) || file.binaryResource) return
    visiting.add(file.id)
    const source = overrideContentById?.[file.id] ?? drafts[file.id] ?? file.content
    for (const specifier of extractRelativeImportSpecifiers(source)) {
      const dep = resolveWorkspaceModule(file.path, specifier, byPath)
      if (dep) visit(dep)
    }
    visiting.delete(file.id)
    visited.add(file.id)
    orderedParts.push(`// ${file.path}\n${stripTypeScriptToJs(source)}`)
  }

  for (const entry of entryFiles) {
    visit(entry)
  }
  return orderedParts
}

function buildConsoleBridgeScript(token: string, channelSource: string): string {
  return `(function () {
  var TOKEN = ${JSON.stringify(token)};
  var SOURCE = ${JSON.stringify(channelSource)};
  function fmt(arg) {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try { return JSON.stringify(arg); } catch (_) { return String(arg); }
  }
  function emit(level, args) {
    try {
      window.parent.postMessage({
        source: SOURCE,
        token: TOKEN,
        level: level,
        message: Array.prototype.map.call(args, fmt).join(' ')
      }, '*');
    } catch (_) {}
  }
  ['log', 'info', 'warn', 'error'].forEach(function (method) {
    var orig = console[method];
    console[method] = function () {
      emit(method === 'log' ? 'info' : method, arguments);
      if (orig) orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function (ev) {
    emit('error', [ev.message + (ev.lineno ? ' (line ' + ev.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    emit('error', ['Unhandled rejection:', ev.reason]);
  });
})();`
}

function injectHtmlThemeAttribute(html: string, theme: KumiThemeMode): string {
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b([^>]*)>/i, (_match, attrs: string) => {
      if (/\bdata-theme\s*=/i.test(attrs)) {
        return `<html${attrs.replace(/\bdata-theme\s*=\s*["'][^"']*["']/i, `data-theme="${theme}"`)}>`
      }
      return `<html${attrs} data-theme="${theme}">`
    })
  }
  return `<html data-theme="${theme}">${html}</html>`
}

export function buildLivePreviewSrcDoc(
  files: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  previewToken: string,
  options: {
    readonly theme: KumiThemeMode
    readonly logOnLoad?: boolean
    readonly overrideHtmlFile?: CodeWorkspaceFile
  }
): string {
  const { theme, logOnLoad = false, overrideHtmlFile } = options
  const getLiveContent = (file: CodeWorkspaceFile): string => drafts[file.id] ?? file.content
  const byPath = new Map<string, CodeWorkspaceFile>()
  for (const f of files) {
    byPath.set(f.path, f)
  }

  const htmlFile =
    overrideHtmlFile ??
    byPath.get('index.html') ??
    files.find((f) => getFileExtension(f.name) === 'html')

  const rawHtml = htmlFile
    ? getLiveContent(htmlFile)
    : `<!doctype html><html data-theme="${theme}"><body style="font-family:system-ui;padding:24px;"><h3>No index.html found</h3><p>Create an <code>index.html</code> file to launch Live Preview.</p></body></html>`

  let bundledHtml = injectHtmlThemeAttribute(rawHtml, theme)

  // Inline referenced stylesheets from the workspace
  bundledHtml = bundledHtml.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullMatch, href: string) => {
      const normalizedHref = href.replace(/^\.\//, '').replace(/^\/+/, '')
      const cssFile = byPath.get(normalizedHref)
      if (!cssFile) return fullMatch
      return `<style data-source="${normalizedHref}">\n${getLiveContent(cssFile)}\n</style>`
    }
  )

  // Collect entry script files referenced by <script src="..."> tags in HTML
  const entryScripts: CodeWorkspaceFile[] = []
  bundledHtml = bundledHtml.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (fullMatch, src: string) => {
      const normalizedSrc = src.replace(/^\.\//, '').replace(/^\/+/, '')
      const target = byPath.get(normalizedSrc)
      if (!target) return fullMatch
      entryScripts.push(target)
      return ''
    }
  )

  if (entryScripts.length === 0) {
    const pricingFile = byPath.get('src/pricing.ts')
    if (pricingFile) entryScripts.push(pricingFile)
  }

  const scriptParts = collectLocalModuleBundle(entryScripts, files, drafts)

  const calculatorGlue = `
(function wireBeaconCalculator() {
  var eventsEl = document.getElementById('events-input');
  var seatsEl = document.getElementById('seats-input');
  var summaryEl = document.getElementById('summary-output');
  if (!eventsEl || !seatsEl || !summaryEl || typeof renderSummaryText !== 'function') return;
  function renderEstimate(shouldLog) {
    var events = Number(eventsEl.value || 0);
    var seats = Number(seatsEl.value || 1);
    try {
      var text = renderSummaryText(events, seats);
      var quote = typeof estimateMonthlyInvoice === 'function' ? estimateMonthlyInvoice(events, seats) : null;
      summaryEl.textContent = text;
      if (quote) {
        var meta = document.createElement('div');
        meta.style.cssText = 'margin-top:6px;font-size:12px;font-weight:500;opacity:0.78;';
        meta.textContent = 'Base $' + quote.baseUsd + ' + Seats $' + quote.seatUsd + ' + Overage $' + quote.overageUsd + ' = $' + quote.totalUsd + '/mo';
        summaryEl.appendChild(meta);
      }
      if (shouldLog) {
        console.log('[Preview]', text);
      }
    } catch (err) {
      summaryEl.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
      console.error(err);
    }
  }
  eventsEl.addEventListener('input', function () { renderEstimate(true); });
  seatsEl.addEventListener('input', function () { renderEstimate(true); });
  renderEstimate(${logOnLoad ? 'true' : 'false'});
})();`

  const fallbackThemeStyle = `<style data-kumi-preview-theme>
:root[data-theme='dark'] body { background-color: #111317; color: #f1f5f9; }
</style>`
  const consoleBridge = `<script>${escapeScriptClose(buildConsoleBridgeScript(previewToken, 'beacon-preview-console'))}</script>`
  const appScript =
    scriptParts.length > 0
      ? `<script>\n${escapeScriptClose(scriptParts.join('\n\n'))}\n${escapeScriptClose(calculatorGlue)}\n</script>`
      : ''

  if (/<head\b[^>]*>/i.test(bundledHtml)) {
    bundledHtml = bundledHtml.replace(
      /<head\b[^>]*>/i,
      (match) => `${match}\n${fallbackThemeStyle}\n${consoleBridge}`
    )
  } else {
    bundledHtml = `${fallbackThemeStyle}\n${consoleBridge}\n${bundledHtml}`
  }

  if (appScript) {
    if (/<\/body>/i.test(bundledHtml)) {
      bundledHtml = bundledHtml.replace(/<\/body>/i, () => `${appScript}\n</body>`)
    } else {
      bundledHtml = `${bundledHtml}\n${appScript}`
    }
  }

  return bundledHtml
}

export function buildTsSandboxRunnerSrcDoc(
  file: CodeWorkspaceFile,
  liveContent: string,
  allFiles: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  token: string
): string {
  const orderedParts = collectLocalModuleBundle([file], allFiles, drafts, {
    [file.id]: liveContent
  })
  const combinedCode = orderedParts.join('\n\n')

  const runnerScript = `(function () {
  var TOKEN = ${JSON.stringify(token)};
  var t0 = performance.now();
  var captured = [];
  function fmt(arg) {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try { return JSON.stringify(arg, null, 2); } catch (_) { return String(arg); }
  }
  ['log', 'info', 'warn', 'error'].forEach(function (method) {
    console[method] = function () {
      captured.push({
        level: method === 'log' ? 'info' : method,
        source: method === 'error' ? 'stderr' : 'stdout',
        message: Array.prototype.map.call(arguments, fmt).join(' ')
      });
    };
  });
  try {
${combinedCode}
    if (captured.length === 0) {
      if (typeof renderSummaryText === 'function' && typeof estimateMonthlyInvoice === 'function') {
        var breakdown = estimateMonthlyInvoice(420000, 12);
        console.log(renderSummaryText(420000, 12));
        console.log(JSON.stringify(breakdown, null, 2));
      } else if (typeof formatUsd === 'function' && typeof formatCompactNumber === 'function') {
        console.log('formatUsd(1248.5) =>', formatUsd(1248.5));
        console.log('formatCompactNumber(420000) =>', formatCompactNumber(420000));
      } else if (typeof main === 'function') {
        var res = main();
        if (res !== undefined) console.log(res);
      } else {
        console.info('Module evaluated cleanly (no console output emitted).');
      }
    }
    var elapsed = Math.max(1, Math.round(performance.now() - t0));
    window.parent.postMessage({
      source: 'beacon-code-runner',
      token: TOKEN,
      ok: true,
      exitCode: 0,
      durationMs: elapsed,
      logs: captured
    }, '*');
  } catch (err) {
    var elapsedErr = Math.max(1, Math.round(performance.now() - t0));
    var errMsg = err && err.message ? err.message : String(err);
    captured.push({ level: 'error', source: 'stderr', message: errMsg });
    window.parent.postMessage({
      source: 'beacon-code-runner',
      token: TOKEN,
      ok: false,
      exitCode: 1,
      durationMs: elapsedErr,
      error: errMsg,
      logs: captured
    }, '*');
  }
})();`

  return `<!doctype html><html><body><script>${escapeScriptClose(runnerScript)}</script></body></html>`
}

export function searchFilesLocally(
  files: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  query: string,
  useRegex: boolean,
  caseSensitive: boolean
): { readonly hits: readonly BackendSearchHit[]; readonly error: string | null } {
  if (!query) return { hits: [], error: null }
  let regex: RegExp
  try {
    const flags = caseSensitive ? 'g' : 'gi'
    const pattern = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    regex = new RegExp(pattern, flags)
  } catch (err) {
    // Why: Surface invalid regular expression feedback cleanly in the Search rail.
    return {
      hits: [],
      error: err instanceof Error ? err.message : 'Invalid regular expression'
    }
  }

  const hits: BackendSearchHit[] = []
  const sorted = files.toSorted((a, b) => a.path.localeCompare(b.path))
  for (const file of sorted) {
    if (file.binaryResource) continue
    const content = drafts[file.id] ?? file.content
    const lines = content.split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? ''
      regex.lastIndex = 0
      let match = regex.exec(line)
      while (match) {
        const matchLen = Math.max(1, match[0].length)
        hits.push({
          fileId: file.id,
          path: file.path,
          line: i + 1,
          col: match.index + 1,
          matchLength: matchLen,
          preview: line.trim().slice(0, 180)
        })
        if (hits.length >= 200) return { hits, error: null }
        if (match[0].length === 0) {
          regex.lastIndex += 1
        }
        match = regex.exec(line)
      }
    }
  }
  return { hits, error: null }
}
