// Unit tests for shared internal TreeWalker DOM find/highlight utilities (viewer/domFind.ts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearDomFindMarks,
  clearDomFindMarksInRoot,
  highlightDomTextNodes,
  setActiveDomFindMark
} from './domFind.js'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('viewer/domFind', () => {
  it('highlights matches case-insensitively and case-sensitively while skipping excluded tags', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<p>Hello Kumi and kumi!</p><script>const kumi = 1;</script><style>.kumi{}</style><noscript>kumi</noscript><template><span>kumi</span></template><mark>kumi</mark>'
    document.body.appendChild(root)

    expect(highlightDomTextNodes(root, '')).toEqual([])

    const ciMarks = highlightDomTextNodes(root, 'kumi', {
      markAttribute: 'data-kumi-find',
      markClassName: 'kumi-find-mark'
    })
    expect(ciMarks).toHaveLength(2)
    expect(ciMarks.map((m) => m.textContent)).toEqual(['Kumi', 'kumi'])
    expect(ciMarks.every((m) => m.hasAttribute('data-kumi-find'))).toBe(true)
    expect(ciMarks.every((m) => m.className === 'kumi-find-mark')).toBe(true)

    clearDomFindMarks(ciMarks)
    expect(root.querySelectorAll('mark[data-kumi-find]')).toHaveLength(0)
    expect(root.querySelector('p')?.textContent).toBe('Hello Kumi and kumi!')

    const csMarks = highlightDomTextNodes(root, 'Kumi', {
      caseSensitive: true,
      markAttribute: 'data-kumi-find-mark'
    })
    expect(csMarks).toHaveLength(1)
    expect(csMarks[0]?.textContent).toBe('Kumi')
    expect(csMarks[0]?.className).toBe('')

    clearDomFindMarksInRoot(root, 'data-kumi-find-mark')
    expect(root.querySelectorAll('mark[data-kumi-find-mark]')).toHaveLength(0)
  })

  it('toggles data-active and calls scrollIntoView only on the active mark', () => {
    const root = document.createElement('div')
    root.textContent = 'foo bar foo baz foo'
    document.body.appendChild(root)

    const marks = highlightDomTextNodes(root, 'foo')
    const spies = marks.map((m) => {
      const fn = vi.fn()
      m.scrollIntoView = fn
      return fn
    })

    setActiveDomFindMark(marks, 1)
    expect(marks[0]?.hasAttribute('data-active')).toBe(false)
    expect(marks[1]?.hasAttribute('data-active')).toBe(true)
    expect(marks[2]?.hasAttribute('data-active')).toBe(false)
    expect(spies[0]).not.toHaveBeenCalled()
    expect(spies[1]).toHaveBeenCalledWith({ block: 'nearest' })
    expect(spies[2]).not.toHaveBeenCalled()
  })
})
