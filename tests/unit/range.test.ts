import { describe, expect, it } from 'vitest'
import { resolveRange } from '../../src/lib/insights/range'

/**
 * A custom range is two dates typed by hand, and a date input reports every
 * keystroke on the way. These are the half-finished values it really sends.
 */
describe('a custom range', () => {
  const today = '2026-12-09'
  const of = (from?: string, to?: string) => resolveRange('custom', today, { from, to })

  it('uses both dates once both are given', () => {
    const r = of('2026-11-10', '2026-11-16')
    expect([r.from, r.to]).toEqual(['2026-11-10', '2026-11-16'])
    expect(r.label).toBe('10–16 November 2026')
  })

  it('keeps the start when only the start is given', () => {
    expect(of('2026-11-10').from).toBe('2026-11-10')
    expect(of('2026-11-10').to).toBe(today)
  })

  it('counts back thirty days when only the end is given', () => {
    const r = of(undefined, '2026-11-16')
    expect([r.from, r.to]).toEqual(['2026-10-18', '2026-11-16'])
  })

  it('does not let a half-typed year throw away the other date', () => {
    // Typing 2026 into the end field sends these in turn. None of them is an
    // answer, and the start the person already chose must survive all of them.
    for (const partial of ['0002-11-16', '0020-11-16', '0202-11-16']) {
      const r = of('2026-11-10', partial)
      expect(r.from).toBe('2026-11-10')
      expect(r.to).toBe(today)
    }
    // And the finished value is taken.
    expect(of('2026-11-10', '2026-11-16').to).toBe('2026-11-16')
  })

  it('reads a backwards pair as the pair in the other order', () => {
    const r = of('2026-11-16', '2026-11-10')
    expect([r.from, r.to]).toEqual(['2026-11-10', '2026-11-16'])
  })

  it('refuses a date in the future, today being the last day there is', () => {
    expect(of('2026-11-10', '2027-06-01').to).toBe(today)
    expect(of('2027-06-01', undefined).from).toBe('2026-11-10')
  })

  it('ignores something that is not a date at all', () => {
    expect(of('', '').to).toBe(today)
    expect(of('not-a-date', '2026-11-16').from).toBe('2026-10-18')
    expect(of('2026-02-30', '2026-11-16').from).toBe('2026-10-18')
  })
})
