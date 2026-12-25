import { describe, expect, it } from 'vitest'
import { evenColumns } from '../../src/components/figures'

describe('evenColumns', () => {
  it('fills the last row whenever a choice allows it', () => {
    expect(evenColumns(15, [5, 4, 6, 3])).toBe(5)
    expect(evenColumns(10, [5, 4, 6, 3])).toBe(5)
    expect(evenColumns(8, [5, 4, 6, 3])).toBe(4)
    expect(evenColumns(4, [5, 4, 6, 3])).toBe(4)
    expect(evenColumns(12, [5, 4, 6, 3])).toBe(4)
  })
  it('otherwise leaves the smallest gap', () => {
    expect(evenColumns(14, [5, 4, 6, 3])).toBe(5)
    expect(evenColumns(7, [5, 4, 6, 3])).toBe(4)
  })
})
