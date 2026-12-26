#!/usr/bin/env node
// AST code-craft gate for @jeryfan/kumi (AGENTS.md §4).
// Enforces: no `export *` in src/ barrels, `// Why:` on non-const `as` casts and silent `catch`,
// and no production mock/demo files or runtime switches.
import { parse } from '@babel/parser'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), '..')

const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?)$/
const NON_PROD_FILE_RE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$)/
const TEST_OR_FIXTURE_PATH_RE = /(?:^|\/)(?:test|tests|__tests__|fixtures|test-support)\//i
const BARREL_FILE_RE = /^src\/(?:.+\/)?index\.(?:ts|tsx|mts)$/
const MOCK_DEMO_FILE_RE = /(?:mock|demo)/i
const DEMO_RUNTIME_RE = /\?demo=|\bdemoMode\b/
const DIRECTIVE_ONLY_COMMENT_RE =
  /^(?:@ts-(?:expect-error|ignore|nocheck)|(?:oxlint|eslint|biome)-(?:disable|ignore)(?:-next-line|-line)?[^\n]*|prettier-ignore|@?vite-ignore)$/i
const WHY_COMMENT_RE = /\bwhy\s*:/i

function main() {
  const result = checkCraft(REPO_ROOT)
  if (result.hits.length > 0) {
    console.error(`\nCode craft check failed with ${result.hits.length} violation(s):`)
    for (const hit of result.hits) {
      console.error(`  x [${hit.rule}] ${hit.file}:${hit.line}: ${hit.detail}`)
    }
    process.exit(1)
  }
  console.log(
    `[check-craft] OK (${result.fileCount} prod files scanned; export-star: 0, unexplained-as: 0, silent-catch: 0, prod-mock/demo: 0, render-ref-write: 0)`
  )
}

export function checkCraft(repoRoot = REPO_ROOT) {
  const hits = []
  const files = [
    ...collectProdFiles(join(repoRoot, 'src'), repoRoot),
    ...collectProdFiles(join(repoRoot, 'scripts'), repoRoot)
  ]

  for (const relPath of files) {
    if (relPath.startsWith('src/') && MOCK_DEMO_FILE_RE.test(relPath)) {
      hits.push({
        rule: 'no-prod-mock-demo',
        file: relPath,
        line: 1,
        detail: 'production source file name must not contain mock/demo'
      })
    }
    const source = readFileSync(join(repoRoot, relPath), 'utf8')
    hits.push(...analyzeSourceCraft(source, relPath))
  }

  return { hits, fileCount: files.length }
}

const REACT_COMPONENT_OR_HOOK_RE = /^(?:[A-Z][A-Za-z0-9]*|use[A-Z][A-Za-z0-9]*)$/

export function analyzeSourceCraft(source, relPath) {
  const hits = []
  const normalized = relPath.replaceAll('\\', '/')
  const isJsx = normalized.endsWith('.tsx') || normalized.endsWith('.jsx')
  const ast = parse(source, {
    sourceType: 'module',
    plugins: isJsx ? ['typescript', 'jsx'] : ['typescript'],
    errorRecovery: true
  })

  if (normalized.startsWith('src/') && DEMO_RUNTIME_RE.test(source)) {
    hits.push({
      rule: 'no-prod-mock-demo',
      file: normalized,
      line: 1,
      detail: 'production source must not reference ?demo= or demoMode'
    })
  }

  const lines = source.split('\n')
  const isBarrel = BARREL_FILE_RE.test(normalized)

  walkAst(ast.program, (node) => {
    if (isBarrel && node.type === 'ExportAllDeclaration') {
      hits.push({
        rule: 'no-export-star',
        file: normalized,
        line: node.loc?.start.line ?? 1,
        detail: `barrel must use explicit named exports instead of "export * from '${node.source?.value ?? ''}'"`
      })
    }

    if (node.type === 'TSAsExpression' && !isAsConst(node)) {
      const lineNum = node.loc?.start.line ?? 1
      if (!hasAdjacentWhyComment(lines, lineNum, node.comments)) {
        hits.push({
          rule: 'as-cast-why',
          file: normalized,
          line: lineNum,
          detail: 'non-const `as` type assertion requires an adjacent `// Why:` comment'
        })
      }
    }

    if (node.type === 'CatchClause' && !catchRethrows(node.body)) {
      const catchLine = node.loc?.start.line ?? 1
      const bodyFirstLine = node.body?.body?.[0]?.loc?.start.line ?? catchLine + 1
      if (
        !hasAdjacentWhyComment(lines, catchLine, node.leadingComments) &&
        !hasWhyCommentInRange(lines, catchLine, bodyFirstLine)
      ) {
        hits.push({
          rule: 'silent-catch-why',
          file: normalized,
          line: catchLine,
          detail: 'non-rethrowing catch block requires an adjacent `// Why:` explanation comment'
        })
      }
    }

    if (normalized.startsWith('src/')) {
      const fnBody = extractReactRenderBody(node)
      if (fnBody) {
        checkRenderRefWrites(fnBody, normalized, hits)
      }
    }
  })

  return hits
}

function extractReactRenderBody(node) {
  if (
    node.type === 'FunctionDeclaration' &&
    typeof node.id?.name === 'string' &&
    REACT_COMPONENT_OR_HOOK_RE.test(node.id.name) &&
    node.body?.type === 'BlockStatement'
  ) {
    return node.body
  }
  if (
    node.type === 'VariableDeclarator' &&
    node.id?.type === 'Identifier' &&
    REACT_COMPONENT_OR_HOOK_RE.test(node.id.name) &&
    node.init
  ) {
    const fn = unwrapMemoOrForwardRef(node.init)
    if (fn && fn.body?.type === 'BlockStatement') {
      return fn.body
    }
  }
  return null
}

function unwrapMemoOrForwardRef(expr) {
  if (expr.type === 'FunctionExpression' || expr.type === 'ArrowFunctionExpression') {
    return expr
  }
  if (expr.type === 'CallExpression' && expr.arguments?.length > 0) {
    const calleeName =
      expr.callee?.type === 'Identifier'
        ? expr.callee.name
        : expr.callee?.type === 'MemberExpression' && expr.callee.property?.type === 'Identifier'
          ? expr.callee.property.name
          : ''
    if (calleeName === 'memo' || calleeName === 'forwardRef') {
      return unwrapMemoOrForwardRef(expr.arguments[0])
    }
  }
  return null
}

function checkRenderRefWrites(bodyBlock, file, hits) {
  const refNames = new Set()
  walkShallowBlock(bodyBlock, (node) => {
    if (
      node.type === 'VariableDeclarator' &&
      node.id?.type === 'Identifier' &&
      node.init?.type === 'CallExpression'
    ) {
      const callee = node.init.callee
      const isUseRef =
        (callee?.type === 'Identifier' && callee.name === 'useRef') ||
        (callee?.type === 'MemberExpression' &&
          callee.property?.type === 'Identifier' &&
          callee.property.name === 'useRef')
      if (isUseRef) {
        refNames.add(node.id.name)
      }
    }
  })
  if (refNames.size === 0) return

  walkShallowBlock(bodyBlock, (node) => {
    let target = null
    if (node.type === 'AssignmentExpression') {
      target = node.left
    } else if (node.type === 'UpdateExpression') {
      target = node.argument
    }
    if (
      target?.type === 'MemberExpression' &&
      !target.computed &&
      target.object?.type === 'Identifier' &&
      refNames.has(target.object.name) &&
      target.property?.type === 'Identifier' &&
      target.property.name === 'current'
    ) {
      hits.push({
        rule: 'no-render-ref-write',
        file,
        line: target.loc?.start.line ?? 1,
        detail: `mutating "${target.object.name}.current" during render violates React 19 purity; sync inside useIsomorphicLayoutEffect or an event handler`
      })
    }
  })
}

function walkShallowBlock(root, visitor) {
  if (!root || typeof root !== 'object') return
  visitor(root)
  for (const key of Object.keys(root)) {
    if (
      key === 'loc' ||
      key === 'start' ||
      key === 'end' ||
      key === 'tokens' ||
      key === 'comments'
    ) {
      continue
    }
    const child = root[key]
    const visitChild = (item) => {
      if (!item || typeof item.type !== 'string') return
      // Stop descending into nested function bodies (callbacks, effects, event handlers)
      if (
        item.type === 'FunctionDeclaration' ||
        item.type === 'FunctionExpression' ||
        item.type === 'ArrowFunctionExpression' ||
        item.type === 'ObjectMethod' ||
        item.type === 'ClassMethod'
      ) {
        return
      }
      walkShallowBlock(item, visitor)
    }
    if (Array.isArray(child)) {
      for (const item of child) visitChild(item)
    } else {
      visitChild(child)
    }
  }
}

function isAsConst(node) {
  return (
    node.typeAnnotation?.type === 'TSTypeReference' &&
    node.typeAnnotation.typeName?.type === 'Identifier' &&
    node.typeAnnotation.typeName.name === 'const'
  )
}

function catchRethrows(block) {
  let foundThrow = false
  walkAst(block, (child) => {
    if (child.type === 'ThrowStatement') {
      foundThrow = true
    }
  })
  return foundThrow
}

function hasAdjacentWhyComment(lines, lineNum, nodeComments) {
  if (Array.isArray(nodeComments) && nodeComments.some((c) => isWhyCommentText(c.value))) {
    return true
  }
  const currentLine = lines[lineNum - 1] ?? ''
  if (extractInlineCommentTexts(currentLine).some(isWhyCommentText)) {
    return true
  }
  for (let i = lineNum - 2; i >= Math.max(0, lineNum - 4); i -= 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (trimmed.length === 0) break
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      const cleaned = trimmed.replace(/^\/\/\s*|^\/\*\s*|\*\/$|\*\s*/g, '')
      if (isWhyCommentText(cleaned)) return true
      continue
    }
    break
  }
  return false
}

function hasWhyCommentInRange(lines, startLine, endLine) {
  const from = Math.max(0, startLine - 1)
  const to = Math.min(lines.length - 1, endLine)
  for (let i = from; i <= to; i += 1) {
    if (extractInlineCommentTexts(lines[i] ?? '').some(isWhyCommentText)) {
      return true
    }
  }
  return false
}

function extractInlineCommentTexts(line) {
  const results = []
  const slashIdx = line.indexOf('//')
  if (slashIdx >= 0) {
    results.push(line.slice(slashIdx + 2).trim())
  }
  const blockMatch = line.match(/\/\*([\s\S]*?)\*\//)
  if (blockMatch) {
    results.push(blockMatch[1].trim())
  }
  return results
}

function isWhyCommentText(text) {
  const trimmed = text.trim()
  if (DIRECTIVE_ONLY_COMMENT_RE.test(trimmed)) return false
  return WHY_COMMENT_RE.test(trimmed)
}

function walkAst(root, visitor) {
  if (!root || typeof root !== 'object') return
  visitor(root)
  for (const key of Object.keys(root)) {
    if (
      key === 'loc' ||
      key === 'start' ||
      key === 'end' ||
      key === 'tokens' ||
      key === 'comments'
    ) {
      continue
    }
    const child = root[key]
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === 'string') {
          walkAst(item, visitor)
        }
      }
    } else if (child && typeof child.type === 'string') {
      walkAst(child, visitor)
    }
  }
}

function collectProdFiles(dir, repoRoot) {
  if (!existsSync(dir)) return []
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      files.push(...collectProdFiles(full, repoRoot))
    } else if (entry.isFile()) {
      const rel = relative(repoRoot, full).replaceAll('\\', '/')
      if (!CODE_EXT_RE.test(rel)) continue
      if (NON_PROD_FILE_RE.test(rel) || TEST_OR_FIXTURE_PATH_RE.test(rel)) continue
      files.push(rel)
    }
  }
  return files
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  main()
}
