import { describe, expect, it } from 'vitest'
import { immersionSplit } from '../../src/lib/sadhana/immersion'
import { immersionWindow } from '../../src/lib/home'
import type { SadhanaRow } from '../../src/lib/insights/sadhana'

describe('immersionSplit', () => {
  it('splits total immersion into sādhana and the rest, as shares of the base', () => {
    const s = immersionSplit(150, 375, 1440)
    expect(s.totalPct).toBeCloseTo(26.04, 2)
    expect(s.sadhanaPct).toBeCloseTo(10.42, 2)
    expect(s.restPct).toBeCloseTo(15.625, 5)
    expect(s.restMinutes).toBe(225)
    expect(s.share).toBeCloseTo(0.4, 5)
  })

  it('reads the waking basis the same way', () => {
    const s = immersionSplit(60, 120, 960)
    expect(s.totalPct).toBe(12.5)
    expect(s.sadhanaPct).toBe(6.25)
  })

  it('never lets the rest fall below nothing, nor the total below sādhana', () => {
    const s = immersionSplit(90, 60, 1440)
    expect(s.totalMinutes).toBe(90)
    expect(s.restMinutes).toBe(0)
    expect(s.share).toBe(1)
  })

  it('has nothing to share out when nothing was given', () => {
    const s = immersionSplit(0, 0, 1440)
    expect(s.totalPct).toBe(0)
    expect(s.share).toBeNull()
  })

  it('keeps a figure past the base rather than capping it', () => {
    expect(immersionSplit(120, 120, 60).totalPct).toBe(200)
  })
})

/** Only the fields immersionWindow reads. */
function row(date: string, logged: boolean, sadhana: number, total: number, isToday = false): SadhanaRow {
  return {
    date, isToday, logged,
    immersion: (sadhana / 1440) * 100,
    immersionMinutes: sadhana,
    totalImmersion: (total / 1440) * 100,
    totalMinutes: total,
    base: 1440,
  } as SadhanaRow
}

describe('immersionWindow', () => {
  it('averages the past days, an unlogged day as nothing, and leaves today out of it', () => {
    const now = [
      row('2026-12-07', true, 144, 288),
      row('2026-12-08', false, 0, 0),
      row('2026-12-09', true, 0, 144),
      row('2026-12-10', true, 1440, 1440, true),
    ]
    const w = immersionWindow(now, [])
    expect(w.avg!.total).toBeCloseTo(10, 5)
    expect(w.avg!.sadhana).toBeCloseTo(10 / 3, 5)
    expect(w.avg!.rest).toBeCloseTo(20 / 3, 5)
    expect(w.avg!.minutes).toBeCloseTo(144, 5)
    expect(w.before).toBeNull()
    // Every day is a column, today too; an empty day stays empty.
    expect(w.days).toHaveLength(4)
    expect(w.days[1]).toEqual({ date: '2026-12-08', logged: false, sadhanaPct: 0, restPct: 0 })
    expect(w.days[0]!.restPct).toBeCloseTo(10, 5)
  })

  it('says nothing for a window with nothing logged', () => {
    expect(immersionWindow([row('2026-12-08', false, 0, 0)], []).avg).toBeNull()
  })
})
