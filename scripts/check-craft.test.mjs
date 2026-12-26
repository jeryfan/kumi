// Unit tests for scripts/check-craft.mjs using Node's built-in test runner.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeSourceCraft } from './check-craft.mjs'

describe('analyzeSourceCraft', () => {
  it('bans export * in src barrels', () => {
    const hits = analyzeSourceCraft("export * from './utils.js'\n", 'src/utils/index.ts')
    assert.ok(hits.some((hit) => hit.rule === 'no-export-star'))
  })

  it('requires // Why: on non-const as assertions and ignores as const', () => {
    const bad = analyzeSourceCraft('const x = value as string\n', 'src/utils/a.ts')
    assert.ok(bad.some((hit) => hit.rule === 'as-cast-why'))

    const okConst = analyzeSourceCraft('const x = { a: 1 } as const\n', 'src/utils/a.ts')
    assert.equal(okConst.length, 0)

    const okWhy = analyzeSourceCraft(
      '// Why: External JSON payload is validated upstream.\nconst x = value as string\n',
      'src/utils/a.ts'
    )
    assert.equal(okWhy.length, 0)

    const badDirectiveOnly = analyzeSourceCraft(
      '// oxlint-disable-next-line\nconst x = value as string\n',
      'src/utils/a.ts'
    )
    assert.ok(badDirectiveOnly.some((hit) => hit.rule === 'as-cast-why'))
  })

  it('requires // Why: on non-rethrowing catch blocks', () => {
    const bad = analyzeSourceCraft('try { run() } catch { return null }\n', 'src/utils/b.ts')
    assert.ok(bad.some((hit) => hit.rule === 'silent-catch-why'))

    const okRethrow = analyzeSourceCraft(
      'try { run() } catch (err) { throw err }\n',
      'src/utils/b.ts'
    )
    assert.equal(okRethrow.length, 0)

    const okWhy = analyzeSourceCraft(
      'try { run() } catch {\n  // Why: Fallback gracefully when storage is unavailable.\n  return null\n}\n',
      'src/utils/b.ts'
    )
    assert.equal(okWhy.length, 0)
  })

  it('bans ?demo= and demoMode in production src', () => {
    const hits = analyzeSourceCraft(
      'export const flag = location.search.includes("?demo=")\n',
      'src/utils/c.ts'
    )
    assert.ok(hits.some((hit) => hit.rule === 'no-prod-mock-demo'))
  })

  it('bans mutating useRef.current directly during render while allowing effect and handler writes', () => {
    const bad = analyzeSourceCraft(
      `export function Sample({ value }: { value: number }) {
        const latestRef = useRef(value)
        latestRef.current = value
        return <div>{value}</div>
      }\n`,
      'src/components/sample/Sample.tsx'
    )
    assert.ok(bad.some((hit) => hit.rule === 'no-render-ref-write'))

    const ok = analyzeSourceCraft(
      `export function Sample({ value }: { value: number }) {
        const latestRef = useRef(value)
        useIsomorphicLayoutEffect(() => {
          latestRef.current = value
        }, [value])
        const onClick = () => {
          latestRef.current = value + 1
        }
        return <button onClick={onClick}>{value}</button>
      }\n`,
      'src/components/sample/Sample.tsx'
    )
    assert.equal(ok.length, 0)
  })
})
