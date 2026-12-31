import { describe, expect, it } from 'vitest'
import { shares } from '../../src/lib/percent'

describe('shares of a whole', () => {
  it('always add up to 100', () => {
    expect(shares([1, 1, 1])).toEqual([34, 33, 33])
    expect(shares([0, 0])).toEqual([0, 0])
    let seed = 7
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let i = 0; i < 2000; i++) {
      const values = Array.from({ length: 2 + (i % 5) }, () => (next() < 0.2 ? 0 : next() * 100))
      const total = values.reduce((a, b) => a + b, 0)
      if (!total) continue
      const free = shares(values)
      const pinned = shares(values, 0)
      expect(free.reduce((a, b) => a + b, 0)).toBe(100)
      expect(pinned.reduce((a, b) => a + b, 0)).toBe(100)
      // A pinned part reads as it does on its own; no part is ever a whole point out.
      expect(pinned[0]).toBe(Math.round((values[0]! / total) * 100))
      for (const s of [free, pinned]) s.forEach((v, j) => expect(Math.abs(v - (values[j]! / total) * 100)).toBeLessThan(1.0001))
    }
  })
})
