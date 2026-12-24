// Unit tests for internal L0 utilities.
import { describe, expect, it, vi } from 'vitest'
import { clamp, cx, hasRenderableNode, mergeRefs, sanitizeDomId } from './index.js'

describe('internal utils', () => {
  it('sanitizes React 19 useId strings into valid CSS and SVG url(#...) safe IDs', () => {
    expect(sanitizeDomId('kumi-slide', '«r0»')).toBe('kumi-slide-r0')
    expect(sanitizeDomId('kumi-md', ':r12:')).toBe('kumi-md-r12')
    expect(sanitizeDomId('kumi-id', ':::')).toBe('kumi-id-id')
  })

  it('joins non-empty string classes with cx', () => {
    expect(cx('a', false, null, undefined, '', 'b')).toBe('a b')
  })

  it('clamps numeric values within bounds and guards NaN', () => {
    expect(clamp(10, 100, 300)).toBe(100)
    expect(clamp(500, 100, 300)).toBe(300)
    expect(clamp(200, 100, 300)).toBe(200)
    expect(clamp(Number.NaN, 100, 300)).toBe(100)
  })

  it('distinguishes renderable React nodes from null, undefined, and booleans', () => {
    expect(hasRenderableNode(undefined)).toBe(false)
    expect(hasRenderableNode(null)).toBe(false)
    expect(hasRenderableNode(false)).toBe(false)
    expect(hasRenderableNode(true)).toBe(false)
    expect(hasRenderableNode(0)).toBe(true)
    expect(hasRenderableNode('')).toBe(true)
    expect(hasRenderableNode('hello')).toBe(true)
    expect(hasRenderableNode({})).toBe(true)
  })

  it('merges RefObject, legacy callback refs, and React 19 cleanup-returning callback refs', () => {
    const refObj: { current: string | null } = { current: null }
    const legacyCalls: Array<string | null> = []
    const legacyRef = (val: string | null) => {
      legacyCalls.push(val)
    }
    const cleanupSpy = vi.fn()
    const cleanupRefCalls: Array<string | null> = []
    const cleanupRef = (val: string | null) => {
      cleanupRefCalls.push(val)
      return cleanupSpy
    }

    const merged = mergeRefs<string>(undefined, null, refObj, legacyRef, cleanupRef)
    const cleanup = merged('node-1')

    expect(refObj.current).toBe('node-1')
    expect(legacyCalls).toEqual(['node-1'])
    expect(cleanupRefCalls).toEqual(['node-1'])
    expect(typeof cleanup).toBe('function')

    // Calling returned cleanup runs cleanup callbacks, passes null to legacy refs, and clears RefObjects (idempotently).
    cleanup?.()
    cleanup?.()
    expect(refObj.current).toBeNull()
    expect(legacyCalls).toEqual(['node-1', null])
    expect(cleanupRefCalls).toEqual(['node-1'])
    expect(cleanupSpy).toHaveBeenCalledTimes(1)
  })

  it('handles direct null detachment on merged refs', () => {
    const refObj: { current: string | null } = { current: 'initial' }
    const legacySpy = vi.fn()
    const merged = mergeRefs<string>(refObj, legacySpy)

    expect(merged(null)).toBeUndefined()
    expect(refObj.current).toBeNull()
    expect(legacySpy).toHaveBeenCalledWith(null)
  })
})
