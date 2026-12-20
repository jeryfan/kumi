// Unit tests for internal L0 utilities.
import { describe, expect, it } from 'vitest'
import { clamp, cx } from './index.js'

describe('internal utils', () => {
  it('joins non-empty string classes with cx', () => {
    expect(cx('a', false, null, undefined, '', 'b')).toBe('a b')
  })

  it('clamps numeric values within bounds and guards NaN', () => {
    expect(clamp(10, 100, 300)).toBe(100)
    expect(clamp(500, 100, 300)).toBe(300)
    expect(clamp(200, 100, 300)).toBe(200)
    expect(clamp(Number.NaN, 100, 300)).toBe(100)
  })
})
