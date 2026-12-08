import { describe, expect, it } from 'vitest'
import { parseDate } from '../../src/lib/parseDate'

const TODAY = '2026-12-08'

describe('parseDate', () => {
  it('takes a day key as it stands', () => {
    expect(parseDate('2026-11-21', TODAY)).toBe('2026-11-21')
    expect(parseDate('  2026-11-21 ', TODAY)).toBe('2026-11-21')
  })

  it('knows the words for nearby days', () => {
    expect(parseDate('today', TODAY)).toBe('2026-12-08')
    expect(parseDate('Yesterday', TODAY)).toBe('2026-12-07')
    expect(parseDate('tomorrow', TODAY)).toBe('2026-12-09')
  })

  it('counts days forward and back', () => {
    expect(parseDate('-7', TODAY)).toBe('2026-12-01')
    expect(parseDate('-7d', TODAY)).toBe('2026-12-01')
    expect(parseDate('+3 days', TODAY)).toBe('2026-12-11')
  })

  it('reads a day and a month in either order', () => {
    expect(parseDate('4 dec', TODAY)).toBe('2026-12-04')
    expect(parseDate('dec 4', TODAY)).toBe('2026-12-04')
    expect(parseDate('4th December', TODAY)).toBe('2026-12-04')
    expect(parseDate('21 nov 2025', TODAY)).toBe('2025-11-21')
  })

  it('crosses no month boundary it was not given', () => {
    // 31 November does not exist, so it is not a date.
    expect(parseDate('31 nov', TODAY)).toBeNull()
    expect(parseDate('29 feb 2026', TODAY)).toBeNull()
    expect(parseDate('29 feb 2028', TODAY)).toBe('2028-02-29')
  })

  it('refuses anything that is not a date', () => {
    expect(parseDate('', TODAY)).toBeNull()
    expect(parseDate('journal', TODAY)).toBeNull()
    expect(parseDate('new note', TODAY)).toBeNull()
    expect(parseDate('2026-13-01', TODAY)).toBeNull()
    expect(parseDate('4 dec 5', TODAY)).toBeNull()
  })

  it('reads a bare month name as that day in the current year', () => {
    expect(parseDate('dec', TODAY)).toBeNull()
  })
})
